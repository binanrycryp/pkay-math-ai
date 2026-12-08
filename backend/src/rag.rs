//! Retrieval over the Khmer math corpus built by `rag/build_dataset.py`.
//!
//! Default engine is BM25 over word tokens plus Khmer character 3-grams (Khmer is
//! written without spaces inside compounds, so n-grams keep recall usable). The
//! `Retriever` type is the seam where a BGE-M3 / Qdrant index plugs in: swap `search`
//! for a vector lookup and keep the same `Hit` shape.

use std::collections::HashMap;
use std::path::Path;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Chunk {
    pub id: String,
    pub book_id: String,
    #[serde(default)]
    pub grade: u8,
    #[serde(default)]
    pub edition: String,
    #[serde(default)]
    pub page_start: u32,
    #[serde(default)]
    pub page_end: u32,
    #[serde(default)]
    pub chunk_type: String,
    #[serde(default)]
    pub lesson: Option<String>,
    #[serde(default)]
    pub section: Option<String>,
    #[serde(default)]
    pub quality: Option<String>,
    #[serde(default)]
    pub ocr_conf: Option<f32>,
    pub text: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Hit {
    pub chunk: Chunk,
    pub score: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct Citation {
    pub chunk_id: String,
    pub book_id: String,
    pub grade: u8,
    pub page_start: u32,
    pub page_end: u32,
    pub chunk_type: String,
    pub score: f64,
    pub snippet: String,
}

impl From<&Hit> for Citation {
    fn from(h: &Hit) -> Self {
        let snippet: String = h.chunk.text.chars().take(220).collect();
        Self {
            chunk_id: h.chunk.id.clone(),
            book_id: h.chunk.book_id.clone(),
            grade: h.chunk.grade,
            page_start: h.chunk.page_start,
            page_end: h.chunk.page_end,
            chunk_type: h.chunk.chunk_type.clone(),
            score: (h.score * 1000.0).round() / 1000.0,
            snippet,
        }
    }
}

pub struct Retriever {
    chunks: Vec<Chunk>,
    postings: HashMap<String, Vec<(u32, u32)>>,
    doc_len: Vec<u32>,
    avg_len: f64,
}

const K1: f64 = 1.2;
const B: f64 = 0.75;

fn is_khmer(c: char) -> bool {
    ('\u{1780}'..='\u{17ff}').contains(&c)
}

/// Word tokens + Khmer 3-grams. Latin words are lower-cased.
fn tokenize(text: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::with_capacity(64);
    let mut word = String::new();
    let mut khmer_run: Vec<char> = Vec::new();

    fn flush_word(word: &mut String, out: &mut Vec<String>) {
        // keep single letters (x, a, n) because math queries rely on them
        let keep = word.len() > 1 || (word.len() == 1 && word.chars().all(|c| c.is_alphabetic()));
        if keep {
            out.push(word.to_lowercase());
        }
        word.clear();
    }
    fn flush_run(run: &mut Vec<char>, out: &mut Vec<String>) {
        if run.len() >= 3 {
            for w in run.windows(3) {
                out.push(w.iter().collect());
            }
        }
        run.clear();
    }

    for c in text.chars() {
        if is_khmer(c) {
            flush_word(&mut word, &mut out);
            khmer_run.push(c);
        } else if c.is_alphanumeric() {
            flush_run(&mut khmer_run, &mut out);
            if c.is_ascii_alphanumeric() {
                word.push(c);
            } else {
                flush_word(&mut word, &mut out);
                out.push(c.to_lowercase().to_string());
            }
        } else {
            flush_word(&mut word, &mut out);
            flush_run(&mut khmer_run, &mut out);
        }
    }
    flush_word(&mut word, &mut out);
    flush_run(&mut khmer_run, &mut out);
    out
}

impl Retriever {
    pub fn load(path: &Path) -> anyhow::Result<Self> {
        let raw = std::fs::read_to_string(path)
            .map_err(|e| anyhow::anyhow!("cannot read RAG data {}: {e}", path.display()))?;
        let mut chunks = Vec::new();
        for line in raw.lines() {
            if line.trim().is_empty() {
                continue;
            }
            let c: Chunk = serde_json::from_str(line)
                .map_err(|e| anyhow::anyhow!("bad chunk line: {e}"))?;
            chunks.push(c);
        }

        let mut postings: HashMap<String, Vec<(u32, u32)>> = HashMap::new();
        let mut doc_len = Vec::with_capacity(chunks.len());
        for (idx, chunk) in chunks.iter().enumerate() {
            let toks = tokenize(&chunk.text);
            doc_len.push(toks.len() as u32);
            let mut tf: HashMap<&str, u32> = HashMap::new();
            for t in &toks {
                *tf.entry(t.as_str()).or_insert(0) += 1;
            }
            for (term, count) in tf {
                postings
                    .entry(term.to_string())
                    .or_default()
                    .push((idx as u32, count));
            }
        }
        let avg_len = if doc_len.is_empty() {
            0.0
        } else {
            doc_len.iter().sum::<u32>() as f64 / doc_len.len() as f64
        };

        Ok(Self {
            chunks,
            postings,
            doc_len,
            avg_len,
        })
    }

    /// An empty retriever (used when the dataset is missing, so the app still boots).
    pub fn empty() -> Self {
        Self {
            chunks: Vec::new(),
            postings: HashMap::new(),
            doc_len: Vec::new(),
            avg_len: 0.0,
        }
    }

    pub fn len(&self) -> usize {
        self.chunks.len()
    }

    pub fn is_empty(&self) -> bool {
        self.chunks.is_empty()
    }

    pub fn search(&self, query: &str, k: usize) -> Vec<Hit> {
        self.search_filtered(query, k, None)
    }

    pub fn search_filtered(&self, query: &str, k: usize, grade: Option<u8>) -> Vec<Hit> {
        if self.chunks.is_empty() || k == 0 {
            return Vec::new();
        }
        let q_tokens = tokenize(query);
        if q_tokens.is_empty() {
            return Vec::new();
        }
        let n_docs = self.chunks.len() as f64;
        let mut scores: HashMap<u32, f64> = HashMap::new();

        let mut seen: HashMap<&str, bool> = HashMap::new();
        for term in &q_tokens {
            if seen.insert(term.as_str(), true).is_some() {
                continue;
            }
            let Some(list) = self.postings.get(term) else {
                continue;
            };
            let df = list.len() as f64;
            let idf = ((n_docs - df + 0.5) / (df + 0.5) + 1.0).ln();
            // longer Khmer n-grams are more specific; down-weight pure 3-grams a bit
            let weight = if term.chars().all(is_khmer) && term.chars().count() == 3 {
                0.6
            } else {
                1.0
            };
            for (doc, tf) in list {
                let dl = self.doc_len[*doc as usize] as f64;
                let denom = *tf as f64 + K1 * (1.0 - B + B * dl / self.avg_len.max(1.0));
                *scores.entry(*doc).or_insert(0.0) += weight * idf * (*tf as f64 * (K1 + 1.0)) / denom;
            }
        }

        // exact phrase bonus (cheap, helps with short queries and numbers)
        let q_norm = query.trim().to_lowercase();
        if q_norm.chars().count() >= 4 {
            for (idx, chunk) in self.chunks.iter().enumerate() {
                if chunk.text.to_lowercase().contains(&q_norm) {
                    *scores.entry(idx as u32).or_insert(0.0) += 2.0;
                }
            }
        }

        let mut ranked: Vec<(u32, f64)> = scores
            .into_iter()
            .filter(|(idx, _)| match grade {
                Some(g) => self.chunks[*idx as usize].grade == g,
                None => true,
            })
            .collect();
        ranked.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
        ranked.truncate(k);

        ranked
            .into_iter()
            .map(|(idx, score)| Hit {
                chunk: self.chunks[idx as usize].clone(),
                score,
            })
            .collect()
    }

    /// Full text of one chunk (used for context expansion by id).
    pub fn by_id(&self, id: &str) -> Option<&Chunk> {
        self.chunks.iter().find(|c| c.id == id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tokenizer_keeps_khmer_ngrams() {
        let toks = tokenize("សមីការ x^2 + 5");
        assert!(toks.iter().any(|t| t == "សមី"));
        assert!(toks.iter().any(|t| t == "x"));
    }

    #[test]
    fn bm25_ranks_matching_doc_first() {
        let dir = std::env::temp_dir().join("khmer_rag_test");
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("chunks.jsonl");
        std::fs::write(
            &path,
            concat!(
                r#"{"id":"a","book_id":"km-math-9","grade":9,"text":"សមីការដឺក្រេទីពីរ quadratic equation"}"#,
                "\n",
                r#"{"id":"b","book_id":"km-math-7","grade":7,"text":"ការបូកចំនួនគត់ integer addition"}"#
            ),
        )
        .unwrap();
        let r = Retriever::load(&path).unwrap();
        let hits = r.search("សមីការ", 2);
        assert_eq!(hits[0].chunk.id, "a");
        assert!(r.search_filtered("ចំនួន", 2, Some(7))[0].chunk.grade == 7);
    }
}

import { BookOpen, FlaskConical, LineChart, Sigma } from "lucide-react";

interface Props {
  onPickSuggestion: (prompt: string) => void;
  ragChunks?: number;
}

const SUGGESTIONS = [
  { icon: Sigma, label: "ដោះស្រាយសមីការ", prompt: "ដោះស្រាយសមីការ 2x^2 - 7x + 3 = 0 ជាជំហានៗ" },
  { icon: LineChart, label: "ពន្យល់ក្រាហ្វ", prompt: "ពន្យល់ពីក្រាហ្វ y = x^2 - 4 និងចំណុចប្រសព្វអ័ក្ស" },
  { icon: FlaskConical, label: "គីមីវិទ្យា", prompt: "ពន្យល់ពីចំណង covalent នៅក្នុងម៉ូលេគុល H2O" },
  { icon: BookOpen, label: "មេរៀនថ្នាក់ទី ១១", prompt: "សង្ខេបមេរៀនលីមីតថ្នាក់ទី 11" },
];

/**
 * Welcome block for the empty state. It fills the scroll region and centres itself in
 * whatever space is left above the docked composer (`my-auto` inside a flex column).
 */
export function EmptyState({ onPickSuggestion, ragChunks }: Props) {
  return (
    <div
      data-testid="hero"
      className="custom-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-6"
    >
      <div className="mx-auto my-auto w-full max-w-3xl">
        <div className="mx-auto mb-8 max-w-md text-center">
          <h1 className="text-gradient mb-3 text-2xl leading-9 font-normal lg:text-3xl">
            ជំរាបសួរ! តើខ្ញុំអាចជួយអ្វី?
          </h1>
          <p className="text-secondary text-sm leading-5">
            Pkay Math AI ឆ្លើយតាមសៀវភៅសិក្សាខ្មែរ ថ្នាក់ទី ៧–១២
            {typeof ragChunks === "number" ? ` · ${ragChunks} កថាខណ្ឌ` : ""}។
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3">
          {SUGGESTIONS.map((s) => (
            <button
              key={s.label}
              type="button"
              data-testid="suggestion"
              onClick={() => onPickSuggestion(s.prompt)}
              className="border-line text-secondary hover:bg-field hover:text-primary flex cursor-pointer items-center gap-2 rounded-full border bg-transparent px-4 py-2.5 text-sm font-medium transition-colors"
            >
              <s.icon className="text-secondary size-5 shrink-0" aria-hidden />
              {s.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

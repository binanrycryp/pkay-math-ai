import { useEffect, useRef, useState } from "react";
import { Eraser, X } from "lucide-react";

interface Props {
  open: boolean;
  onClose: () => void;
  onSubmit: (image: Blob, note: string) => void;
}

const BOARD = "#343541";
const STROKE = "#ECECEC";

/**
 * Freehand board: exports a PNG blob and hands it to `/api/chat-with-image`.
 * Drawn in brand blue on ink so the export stays inside the palette.
 */
export function DrawModal({ open, onClose, onSubmit }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [note, setNote] = useState("");
  const [empty, setEmpty] = useState(true);

  const paintBackground = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.fillStyle = BOARD;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = STROKE;
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
  };

  useEffect(() => {
    if (!open) return;
    paintBackground();
    setEmpty(true);
    setNote("");
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const start = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    drawing.current = true;
    setEmpty(false);
    const { x, y } = point(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    (e.target as HTMLCanvasElement).setPointerCapture(e.pointerId);
  };

  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const { x, y } = point(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const end = () => {
    drawing.current = false;
  };

  const submit = () => {
    const canvas = canvasRef.current;
    if (!canvas || empty) return;
    canvas.toBlob((blob) => {
      if (blob) onSubmit(blob, note);
      onClose();
    }, "image/png");
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4 pb-safe-bottom">
      <button
        aria-label="បិទ"
        onClick={onClose}
        className="bg-page/80 absolute inset-0 backdrop-blur-sm"
      />
      <div
        data-testid="draw-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="draw-title"
        className="border-line bg-chat animate-rise relative flex max-h-[92dvh] w-full max-w-2xl flex-col gap-3 overflow-y-auto rounded-2xl border p-4 shadow-[0_30px_80px_-20px_rgba(30,58,138,0.95)]"
      >
        <div className="flex items-center justify-between">
          <h3 id="draw-title" className="text-[15px] font-bold">
            គូរ ឬសរសេរបញ្ហារបស់អ្នក
          </h3>
          <button
            onClick={onClose}
            aria-label="បិទ"
            className="border-line-soft bg-field text-secondary hover:border-primary hover:text-primary grid size-8 place-items-center rounded-lg border transition-colors"
          >
            <X className="size-4" />
          </button>
        </div>

        <canvas
          ref={canvasRef}
          width={960}
          height={720}
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={end}
          onPointerLeave={end}
          aria-label="តារាងគូរ"
          data-testid="canvas"
          className="border-line bg-chat w-full cursor-crosshair touch-none rounded-xl border border-dashed"
          style={{ aspectRatio: "4 / 3" }}
        />

        <label htmlFor="draw-note" className="text-tertiary text-[12.5px]">
          ចំណាំខ្លីៗ (ស្រេចចិត្ត)
        </label>
        <input
          id="draw-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={300}
          placeholder="ឧ. ដោះស្រាយសមីការនេះ"
          className="border-line-soft bg-field placeholder:text-tertiary h-11 rounded-xl border px-3 text-[14px] outline-none focus:border-primary"
        />

        <div className="flex justify-end gap-2">
          <button
            onClick={() => {
              paintBackground();
              setEmpty(true);
            }}
            className="border-line-soft bg-field text-secondary hover:border-primary hover:text-primary flex h-11 items-center gap-2 rounded-xl border px-3.5 text-[13.5px] font-semibold transition-colors"
          >
            <Eraser className="size-4" /> លុប
          </button>
          <button
            onClick={submit}
            disabled={empty}
            className="border-primary bg-primary text-on-primary h-11 rounded-xl border px-4 text-[13.5px] font-bold transition-[filter] hover:brightness-110 disabled:opacity-40"
          >
            ផ្ញើរូបភាព
          </button>
        </div>
      </div>
    </div>
  );
}

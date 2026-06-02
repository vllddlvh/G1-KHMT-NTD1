import { useEffect, useState } from "react";
import type { Molecule, Reaction } from "@/lib/chemistry";
import {
  getChemistryApiConfig,
  fetchExternalChemistryData,
  mergeChemistryData,
  normalizeMolecule,
  normalizeReaction,
  type ChemistryData,
} from "@/lib/chemistry-api";
import { BUILTIN_MOLECULES, BUILTIN_REACTIONS } from "@/lib/reaction-data";

export function useChemistryData() {
  const [molecules, setMolecules] = useState<Molecule[]>([]);
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const apiConfigured = getChemistryApiConfig() !== null;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        // Supabase đã tắt — chỉ dùng API ngoài (nếu cấu hình) + dữ liệu built-in.
        const apiResult = await Promise.allSettled([fetchExternalChemistryData()]);

        if (cancelled) return;

        let apiData: ChemistryData | null = null;

        if (apiResult[0].status === "fulfilled") {
          apiData = apiResult[0].value;
        } else if (import.meta.env.DEV) {
          console.warn("External chemistry API failed", apiResult[0].reason);
        }

        if (!apiConfigured) {
          apiData = null;
        }

        if (!apiData) {
          if (import.meta.env.DEV) {
            console.warn("Không tải được hoá chất từ API ngoài — dùng dữ liệu tích hợp sẵn.");
          }
        }

        const merged = mergeChemistryData(
          { molecules: [], reactions: [] },
          apiData ?? { molecules: [], reactions: [] },
        );

        // Trộn thêm dữ liệu phản ứng tích hợp sẵn (built-in) để phòng thí
        // nghiệm luôn có phản ứng để tương tác.
        const withBuiltins = mergeWithBuiltins(merged);

        setMolecules(withBuiltins.molecules);
        setReactions(withBuiltins.reactions);
      } catch (e: unknown) {
        if (cancelled) return;
        // Trường hợp xấu nhất: vẫn nạp dữ liệu tích hợp sẵn để lab dùng được.
        const fallback = mergeWithBuiltins({ molecules: [], reactions: [] });
        setMolecules(fallback.molecules);
        setReactions(fallback.reactions);
        const msg = e instanceof Error ? e.message : "Failed to load data";
        setError(msg);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return { molecules, reactions, loading, error };
}

// Trộn dữ liệu built-in vào dữ liệu đã merge. Tránh trùng lặp:
// - Molecule trùng theo "formula" (ưu tiên dữ liệu sẵn có từ Supabase/API).
// - Reaction trùng theo chữ ký reactants→products (không phân biệt thứ tự).
function reactionSignature(r: Reaction): string {
  const left = [...r.reactants].sort().join("+");
  const right = [...r.products].sort().join("+");
  return `${left}=>${right}`;
}

function mergeWithBuiltins(base: ChemistryData): ChemistryData {
  const moleculeByFormula = new Map<string, Molecule>();
  for (const m of base.molecules) moleculeByFormula.set(m.formula, m);
  for (const m of BUILTIN_MOLECULES) {
    const normalized = normalizeMolecule(m, "api");
    if (!moleculeByFormula.has(normalized.formula)) {
      moleculeByFormula.set(normalized.formula, normalized);
    }
  }

  const reactionBySignature = new Map<string, Reaction>();
  for (const r of base.reactions) reactionBySignature.set(reactionSignature(r), r);
  for (const r of BUILTIN_REACTIONS) {
    const normalized = normalizeReaction(r, "api");
    const sig = reactionSignature(normalized);
    if (!reactionBySignature.has(sig)) {
      reactionBySignature.set(sig, normalized);
    }
  }

  const molecules = Array.from(moleculeByFormula.values()).sort((a, b) =>
    a.formula.localeCompare(b.formula, "en", { numeric: true, sensitivity: "base" }),
  );
  const reactions = Array.from(reactionBySignature.values()).sort((a, b) =>
    a.equation.localeCompare(b.equation, "en", { numeric: true, sensitivity: "base" }),
  );

  return { molecules, reactions };
}

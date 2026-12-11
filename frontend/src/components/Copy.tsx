import { useState } from "react";
import { ICheck, ICopy } from "./Icons";

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
}

export function useCopy(): [boolean, (t: string) => void] {
  const [done, setDone] = useState(false);
  return [done, async (t: string) => {
    await copyText(t);
    setDone(true);
    setTimeout(() => setDone(false), 1400);
  }];
}

export default function CopyBtn({ text, label = "Copy", className = "copy" }: { text: string; label?: string; className?: string }) {
  const [done, copy] = useCopy();
  return (
    <button className={className} onClick={() => copy(text)}>
      {done ? <ICheck size={14} /> : <ICopy size={14} />}{done ? (label ? "Copied" : "") : label}
    </button>
  );
}

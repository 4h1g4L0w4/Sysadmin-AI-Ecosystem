import { decode } from "./vendor/toon.mjs";

/**
 * Lector tolerante para TOON escrito a mano, solo para memory action=migrate.
 * Repara lo que tiene una única lectura posible: comas o comillas sin escapar dentro del campo
 * de texto libre, conteos [N] incorrectos y metadatos finales faltantes. Lo demás lo rechaza.
 */

export interface Salvaged {
  data: any;
  /** Una línea por fila reparada, para que una persona la revise. */
  repairs: string[];
}

const ISO = "\\d{4}-\\d{2}-\\d{2}T[\\d:.]+Z?";
const TAIL = "source,observed_at,confidence,ttl_days";

/** Separa por comas respetando comillas. Devuelve null si las comillas están mal cerradas. */
export function splitRow(row: string): string[] | null {
  const out: string[] = [];
  let i = 0;
  while (i <= row.length) {
    if (row[i] === '"') {
      let j = i + 1;
      while (j < row.length && row[j] !== '"') j += row[j] === "\\" ? 2 : 1;
      if (j >= row.length || (j + 1 < row.length && row[j + 1] !== ",")) return null;
      out.push(row.slice(i, j + 1));
      if (j + 1 === row.length) break;
      i = j + 2;
    } else {
      const c = row.indexOf(",", i);
      out.push(row.slice(i, c === -1 ? undefined : c));
      if (c === -1) break;
      i = c + 1;
    }
  }
  return out;
}

function scalar(raw: string): string | number | boolean {
  const t = raw.trim();
  if (t.length > 1 && t.startsWith('"') && t.endsWith('"')) {
    return t.slice(1, -1).replace(/\\(.)/g, (_, c) => (c === "n" ? "\n" : c === "t" ? "\t" : c === '"' || c === "\\" ? c : "\\" + c));
  }
  if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(t)) return Number(t);
  if (t === "true" || t === "false") return t === "true";
  return t;
}

/** Texto libre con comillas rotas: saca las sobrantes de los bordes. */
const freeText = (raw: string) => (splitRow(raw)?.length === 1 ? scalar(raw) : raw.trim().replace(/^"+|"+$/g, ""));

function repairRow(row: string, cols: string[], prev: any, lastSeen: string): any | null {
  const spec = cols.join(",");
  const build = (values: any[]) => Object.fromEntries(cols.map((c, i) => [c, values[i]]));

  // facts: key,value,<tail>
  if (spec === `key,value,${TAIL}`) {
    const m = row.match(new RegExp(`^([^,"]+),(.*),([^,]*),(${ISO}),([\\d.]+),([\\d.]+)$`));
    if (m) return build([m[1], freeText(m[2]), scalar(m[3]), m[4], Number(m[5]), Number(m[6])]);
    const short = splitRow(row);
    if (short?.length === 2) return build([short[0], scalar(short[1]), "legacy", lastSeen, 0.7, 30]);
  }
  // riesgos: id,severity,summary,status,<tail>
  if (spec === `id,severity,summary,status,${TAIL}`) {
    const m = row.match(new RegExp(`^([^,"]+),(\\w+),(.*),(\\w+),([^,]*),(${ISO}),([\\d.]+),([\\d.]+)$`));
    if (m) return build([m[1], m[2], freeText(m[3]), m[4], scalar(m[5]), m[6], Number(m[7]), Number(m[8])]);
  }
  // observaciones: id,entity,key,value,<tail>,evidence
  if (spec === `id,entity,key,value,${TAIL},evidence`) {
    const m = row.match(new RegExp(`^([^,"]+),(\\w+:[^,"]+),([^,"]+),(.*?),([^,"]*),(${ISO}),([\\d.]+),([\\d.]+)(?:,(.*))?$`));
    if (m) return build([m[1], m[2], m[3], freeText(m[4]), scalar(m[5]), m[6], Number(m[7]), Number(m[8]), m[9] ? freeText(m[9]) : ""]);
    // Sin id ni entity: se toma la entity de la fila anterior y se informa para revisión.
    const n = row.match(new RegExp(`^([a-z][^,":]*),(.*?),([^,"]*),(${ISO}),([\\d.]+),([\\d.]+)(?:,(.*))?$`));
    if (n && prev?.entity) {
      return build([`${prev.id}-${n[1]}`, prev.entity, n[1], freeText(n[2]), scalar(n[3]), n[4], Number(n[5]), Number(n[6]), n[7] ? freeText(n[7]) : ""]);
    }
  }
  return null;
}

export function salvage(raw: string): Salvaged {
  try {
    return { data: decode(raw), repairs: [] };
  } catch {
    // sigue con el lector tolerante
  }
  const data: any = {};
  const repairs: string[] = [];
  let table: { name: string; cols: string[]; count: number } | null = null;

  const close = () => {
    if (table && data[table.name].length !== table.count) {
      repairs.push(`${table.name}: declaraba ${table.count} filas y tiene ${data[table.name].length}`);
    }
    table = null;
  };

  raw.split(/\r?\n/).forEach((line, idx) => {
    const n = idx + 1;
    if (!line.trim() || line.startsWith("#")) return;
    if (/^\s/.test(line)) {
      if (!table) throw new Error(`línea ${n}: contenido indentado fuera de una tabla`);
      const row = line.trim();
      const parts = splitRow(row);
      const rows = data[table.name];
      if (parts?.length === table.cols.length) {
        rows.push(Object.fromEntries(table.cols.map((c, i) => [c, scalar(parts[i])])));
        return;
      }
      const fixed = repairRow(row, table.cols, rows.at(-1), String(data.last_seen ?? ""));
      if (!fixed) throw new Error(`línea ${n}: fila ambigua, hay que corregirla a mano`);
      rows.push(fixed);
      repairs.push(`línea ${n}: ${JSON.stringify(fixed)}`);
      return;
    }
    close();
    const t = line.match(/^(\w+)\[(\d+)\](?:\{([^}]*)\})?:\s*(.*)$/);
    if (t) {
      const [, name, count, cols, inline] = t;
      data[name] = inline ? (splitRow(inline) ?? [inline]).map(scalar) : [];
      if (cols) table = { name, cols: cols.split(","), count: Number(count) };
      return;
    }
    const kv = line.match(/^(\w+):\s*(.*)$/);
    if (!kv) throw new Error(`línea ${n}: no se reconoce`);
    data[kv[1]] = scalar(kv[2]);
  });
  close();
  return { data, repairs };
}

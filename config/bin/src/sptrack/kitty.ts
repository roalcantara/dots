// Kitty graphics protocol escape sequences for transmitting, placing, and deleting PNG images.

const CHUNK_SIZE = 4096;

/** Encodes a PNG buffer as Kitty graphics transmission chunks (`a=T` to display, `a=t` to store). */
export function transmit(png: Uint8Array, id: number, opts: { display: boolean; z?: number }): string {
  const action = opts.display ? "T" : "t";
  const zPart = opts.z !== undefined ? `,z=${opts.z}` : "";
  const b64 = Buffer.from(png).toString("base64");

  if (b64.length === 0) {
    return `\x1b_Ga=${action},f=100,i=${id}${zPart},C=1,q=2,m=0;\x1b\\`;
  }

  let seq = "";
  for (let i = 0; i < b64.length; i += CHUNK_SIZE) {
    const more = i + CHUNK_SIZE < b64.length ? 1 : 0;
    const chunk = b64.slice(i, i + CHUNK_SIZE);
    seq +=
      i === 0
        ? `\x1b_Ga=${action},f=100,i=${id}${zPart},C=1,q=2,m=${more};${chunk}\x1b\\`
        : `\x1b_Gm=${more};${chunk}\x1b\\`;
  }
  return seq;
}

/** Places a previously transmitted Kitty image `id` at cell pixel offset `(x, y)` and z-index `z`. */
export function place(id: number, x: number, y: number, z: number): string {
  return `\x1b_Ga=p,i=${id},p=1,X=${x},Y=${y},z=${z},C=1,q=2\x1b\\`;
}

/** Deletes all Kitty graphics placements and stored image data in the terminal. */
export function deleteAll(): string {
  return "\x1b_Ga=d,d=A,q=2\x1b\\";
}

/** Deletes placement `p=1` of Kitty image `id` without freeing the stored image data (`d=i`). */
export function deleteImage(id: number): string {
  return `\x1b_Ga=d,d=i,i=${id},p=1,q=2\x1b\\`;
}

export function blankJsonStrings(json: string, field: string): string {
  const needle = `"${field}"`;
  let out = "";
  let i = 0;
  while (i < json.length) {
    const at = json.indexOf(needle, i);
    if (at < 0) {
      out += json.slice(i);
      break;
    }
    let j = at + needle.length;
    while (j < json.length && json[j] !== undefined && /\s/.test(json[j])) j += 1;
    if (json[j] !== ":") {
      out += json.slice(i, j);
      i = j;
      continue;
    }
    j += 1;
    while (j < json.length && json[j] !== undefined && /\s/.test(json[j])) j += 1;
    if (json[j] !== '"') {
      out += json.slice(i, j);
      i = j;
      continue;
    }
    j += 1;
    while (j < json.length) {
      if (json[j] === "\\") {
        j += 2;
        continue;
      }
      if (json[j] === '"') {
        j += 1;
        break;
      }
      j += 1;
    }
    out += json.slice(i, at);
    out += `${needle}:""`;
    i = j;
  }
  return out;
}

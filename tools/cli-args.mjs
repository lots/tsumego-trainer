// Tiny --name value / --flag parser used by the interchange CLI tools.
// Repeated options become arrays; --name=value is supported too.
export function parseArgs(argv) {
  const out = { _: [] }
  for (let i = 0; i < argv.length; i += 1) {
    const tok = argv[i]
    if (!tok.startsWith('--')) { out._.push(tok); continue }
    let key = tok.slice(2)
    let value
    const eq = key.indexOf('=')
    if (eq >= 0) { value = key.slice(eq + 1); key = key.slice(0, eq) }
    else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) value = argv[++i]
    else value = true
    if (Object.prototype.hasOwnProperty.call(out, key)) {
      out[key] = Array.isArray(out[key]) ? [...out[key], value] : [out[key], value]
    } else out[key] = value
  }
  return out
}

// Browser stub: @sabaki/sgf requires('fs') at module top level for parseFile();
// the browser app only uses parse(text), so this never gets called.
module.exports = {
  readFileSync() { throw new Error('fs is not available in the browser') },
}

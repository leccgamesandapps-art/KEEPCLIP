/** Bot2 — Keepclip(Stacker) admin + roles */
module.exports = function (req, res) {
  req.query = Object.assign({}, req.query || {}, { bot: 'stacker' });
  return require('./interactions.js')(req, res);
};

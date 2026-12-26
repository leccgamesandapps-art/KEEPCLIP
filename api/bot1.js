/** Bot1 — Keepclip (Media & share) */
module.exports = function (req, res) {
  req.query = Object.assign({}, req.query || {}, { bot: 'media' });
  return require('./interactions.js')(req, res);
};

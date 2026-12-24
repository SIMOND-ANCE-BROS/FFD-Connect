// TEMPORARY (#1178): asks the local helper to do what a flow cannot.
const r = http.get("http://127.0.0.1:4000" + TARGET);
if (!r.ok) throw new Error(TARGET + " → " + r.status + " " + r.body);

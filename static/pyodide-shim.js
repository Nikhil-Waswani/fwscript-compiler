// Runs the Python compiler in the browser (Pyodide) and answers the app's
// fetch("/lex" ...) calls locally, so no server is needed.
(() => {
  const PYODIDE = "https://cdn.jsdelivr.net/pyodide/v0.26.4/full/";
  const FILES = ["api.py", "lexer.py", "parser.py", "ir.py", "optimizer.py", "simulator.py", "semantic.py"];
  const ROUTES = ["/lex", "/parse", "/ir", "/optimize", "/compile", "/simulate"];
  const realFetch = window.fetch.bind(window);

  const ready = (async () => {
    await new Promise((ok, fail) => {
      const s = document.createElement("script");
      s.src = PYODIDE + "pyodide.js"; s.onload = ok; s.onerror = fail;
      document.head.appendChild(s);
    });
    const py = await loadPyodide({ indexURL: PYODIDE });
    for (const f of FILES) {
      py.FS.writeFile("/home/pyodide/" + f, await (await realFetch("/py/" + f)).text());
    }
    py.runPython("import sys; sys.path.insert(0, '/home/pyodide')\nimport api");
    return py.pyimport("api");
  })();

  window.fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? input : input.url;
    const path = new URL(url, location.origin).pathname;
    if (!ROUTES.includes(path) || (init.method || "GET").toUpperCase() !== "POST") {
      return realFetch(input, init);
    }
    const accept = new Headers(init.headers || {}).get("Accept") || "";
    const api = await ready;
    const [status, type, body] = api.handle(path, init.body || "", accept.includes("application/x-ndjson")).toJs();
    return new Response(body, { status, headers: { "Content-Type": type } });
  };
})();

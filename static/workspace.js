"use strict";

document.addEventListener("DOMContentLoaded", () => {
    const $ = id => document.getElementById(id);
    const all = selector => Array.from(document.querySelectorAll(selector));
    const source = $("source-code");
    const pages = all("[data-page]");
    const links = all(".nav-item");
    const phases = all("[data-node]");
    const defaults = { dark: true, motion: true, wrap: false, size: "16", font: "system", collapsed: false };
    const fonts = { system: "ui-monospace, SFMono-Regular, Consolas, monospace", consolas: "Consolas, monospace", courier: "'Courier New', monospace" };
    const initialLog = { runs: 0, success: 0, tokens: 0, rules: 0, optimized: 0, entries: [] };
    const iconSource = "/static/icons.svg#";
    const mobile = matchMedia("(max-width:800px)");
    let page, timer;
    let state = "idle";
    let pendingConfirm;
    let storageAvailable = true;

    function read(key, fallback) {
        try { return JSON.parse(localStorage.getItem("fwscript." + key)) ?? fallback; }
        catch { return fallback; }
    }
    function save(key, value) {
        try { localStorage.setItem("fwscript." + key, JSON.stringify(value)); }
        catch {
            if (storageAvailable) toast("Browser storage is unavailable. Changes will last for this session.", true);
            storageAvailable = false;
        }
    }
    let prefs = { ...defaults, ...read("preferences", {}) };
    function readHistory(fallback) {
        const saved = read("history", fallback);
        if (!Array.isArray(saved?.entries)) return { ...initialLog, entries: [] };
        const history = { ...saved, entries: saved.entries.filter(entry =>
            entry && typeof entry.name === "string" && Number.isFinite(Date.parse(entry.time))).slice(0,100) };
        for (const key of ["runs","success","tokens","rules","optimized"]) {
            if (!Number.isSafeInteger(history[key]) || history[key] < 0) history[key] = 0;
        }
        return history;
    }
    let log = readHistory(initialLog);
    function icon(name) {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        const use = document.createElementNS(svg.namespaceURI, "use");
        svg.setAttribute("class", "icon");
        svg.setAttribute("aria-hidden", "true");
        use.setAttribute("href", iconSource + name);
        svg.append(use);
        return svg;
    }
    function text(tag, value) {
        const el = document.createElement(tag);
        el.textContent = value;
        return el;
    }
    function toast(message, error = false) {
        clearTimeout(timer);
        const el = $("toast");
        el.dataset.error = String(error);
        el.hidden = false;
        el.textContent = message;
        timer = setTimeout(() => { el.hidden = true; }, 4200);
    }
    function applyPrefs() {
        const root = document.documentElement;
        root.dataset.theme = prefs.dark ? "dark" : "light";
        root.classList.toggle("motion-off", !prefs.motion);
        root.classList.toggle("wrap-output", prefs.wrap);
        root.classList.toggle("rail-small", prefs.collapsed);
        root.style.setProperty("--editor-size", prefs.size + "px");
        root.style.setProperty("--editor-font", fonts[prefs.font] || fonts.system);
        for (const key of ["dark", "motion", "wrap"]) $("pref-" + key).checked = prefs[key];
        for (const key of ["size", "font"]) $("pref-" + key).value = prefs[key];
        $("theme-toggle").replaceChildren(icon(prefs.dark ? "Sun" : "Moon"));
        $("theme-toggle").setAttribute("aria-label", prefs.dark ? "Use light theme" : "Use dark theme");
        $("collapse").setAttribute("aria-expanded", String(!prefs.collapsed));
        $("collapse").title = prefs.collapsed ? "Expand sidebar" : "Collapse sidebar";
        $("collapse").setAttribute("aria-label", $("collapse").title);
        $("collapse").querySelector("use").setAttribute("href", iconSource + (prefs.collapsed ? "PanelLeftOpen" : "PanelLeftClose"));
    }
    function setPref(key, value) {
        prefs[key] = value;
        applyPrefs();
        save("preferences", prefs);
    }
    function menu(open) {
        document.body.classList.toggle("mobile-open", open);
        $("scrim").hidden = !open;
        $("mobile-menu").setAttribute("aria-expanded", String(open));
        $("main").inert = open;
        document.querySelector(".topbar").inert = open;
        if (open) links.find(link => link.hasAttribute("aria-current"))?.focus();
    }
    function navigate(focus = true) {
        page = location.hash.slice(1);
        if (!pages.some(el => el.dataset.page === page)) page = "dashboard";
        for (const el of pages) el.hidden = el.dataset.page !== page;
        let label = "";
        for (const link of links) {
            if (link.hash === "#" + page) {
                label = link.getAttribute("aria-label");
                link.setAttribute("aria-current", "page");
            } else link.removeAttribute("aria-current");
        }
        $("crumb").textContent = label;
        document.title = label + " · FWScript";
        document.querySelector(".menu").open = false;
        menu(false);
        $("console-wrap").hidden = state === "idle" || ["history","docs","settings"].includes(page);
        window.scrollTo(0,0);
        if (focus) $("main").focus({preventScroll:true});
        document.dispatchEvent(new CustomEvent("workspace:page", {detail: page}));
    }
    function go(target) {
        if (location.hash !== "#" + target) location.hash = target;
        else navigate(false);
    }
    function confirmChange(title, description, accept) {
        pendingConfirm = accept;
        $("confirm-title").textContent = title;
        $("confirm-body").textContent = description;
        $("confirmation").returnValue = "cancel";
        $("confirmation").showModal();
    }
    $("confirmation").addEventListener("close", () => {
        if ($("confirmation").returnValue === "confirm") pendingConfirm?.();
        pendingConfirm = undefined;
    });
    function updateCursor() {
        const lines = source.value.slice(0,source.selectionStart).split("\n");
        $("cursor").textContent = "Ln " + lines.length + ", Col " + (lines.at(-1).length + 1);
    }
    function syncScroll() {
        $("highlight").scrollTop = source.scrollTop;
        $("highlight").scrollLeft = source.scrollLeft;
        $("line-numbers").scrollTop = source.scrollTop;
    }
    function editor() {
        const value = source.value;
        const lines = value.split("\n");
        $("line-numbers").textContent = lines.map((_,i) => String(i + 1)).join("\n");
        const node = $("highlight");
        const pieces = document.createDocumentFragment();
        const syntax = /\b(?:FIREWALL|ALLOW|DENY|DEFAULT|PORT|IP|TCP|UDP|\d+(?:\.\d+)*)\b/g;
        let offset = 0;
        for (const match of value.matchAll(syntax)) {
            pieces.append(value.slice(offset,match.index));
            const span = text("span",match[0]);
            span.className = /^\d/.test(match[0]) ? "hl-num" : ["TCP","UDP"].includes(match[0]) ? "hl-proto" : "hl-key";
            pieces.append(span);
            offset = match.index + match[0].length;
        }
        pieces.append(value.slice(offset) + "\n");
        node.replaceChildren(pieces);
        const name = value.match(/^\s*FIREWALL\s+([A-Za-z_][A-Za-z_0-9]*)/)?.[1];
        $("policy-name").textContent = name || "Unnamed";
        $("filename").textContent = (name || "Untitled") + ".fw";
        $("policy-rules").textContent = String((value.match(/\b(?:ALLOW|DENY)\s+(?:IP|TCP|UDP)\b/g) || []).length);
        $("editor-status").textContent = !value.trim() ? "Empty" : value === source.defaultValue ? "Sample policy" : "Draft policy";
        phases[0].querySelector("small").textContent = value.trim() ? "Loaded" : "Empty";
        updateCursor();
        syncScroll();
    }
    function replaceSource(value, message, openEditor) {
        source.value = value;
        source.dispatchEvent(new Event("input"));
        if (openEditor) go("editor");
        toast(message);
    }
    function changeSource(action) {
        const target = action === "sample" ? source.defaultValue : action === "new" ? "FIREWALL NewPolicy {\n    DEFAULT DENY;\n}" : "";
        const message = {sample:"Sample policy loaded.",new:"New policy created.",clear:"Workspace cleared."}[action];
        const apply = () => replaceSource(target, message, action !== "clear" || page === "editor");
        if ((action === "clear" && (source.value || state !== "idle")) ||
            (source.value.trim() && source.value !== source.defaultValue && source.value !== target)) {
            confirmChange(action === "clear" ? "Clear workspace?" : "Replace current policy?",
                "This will replace the editor contents and clear the current compiler results. Run history is kept.", apply);
        } else apply();
    }
    function exportFile() {
        const url = URL.createObjectURL(new Blob([source.value],{type:"text/plain;charset=utf-8"}));
        const link = document.createElement("a");
        link.href = url;
        link.download = $("filename").textContent;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url),1000);
        toast("Policy exported.");
    }
    function setNode(el, status) {
        el.dataset.state = status;
        el.querySelector("small").textContent = {idle:"Idle",running:"Running",completed:"Done",failed:"Error"}[status];
    }
    function renderHistory() {
        for (const key of ["runs","tokens","rules","optimized","success"]) $("stat-" + key).textContent = log[key].toLocaleString();
        for (const [id, limit] of [["recent",3],["history-list",100]]) {
            const parent = $(id);
            parent.replaceChildren();
            if (!log.entries.length) {
                const empty = document.createElement("div");
                empty.className = "empty";
                empty.append(icon("History"),text("strong","No compilations yet"),text("p","Compile a policy to see its result here."));
                parent.append(empty);
            }
            for (const entry of log.entries.slice(0,limit)) {
                const row = document.createElement("div");
                row.className = "run-row" + (entry.ok ? "" : " failed");
                const info = document.createElement("div");
                info.append(text("b",entry.name),text("small",entry.ok ? "Compiled · " + entry.rules + " rules" : entry.error));
                const date = new Date(entry.time);
                const stamp = text("time",date.toLocaleString([], {month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"}));
                stamp.dateTime = entry.time;
                row.append(icon(entry.ok ? "CircleCheck" : "TriangleAlert"),info,stamp);
                parent.append(row);
            }
        }
    }
    function recordRun(detail) {
        const data = detail.result;
        const report = data?.optimization?.report;
        const entry = {name:data?.ast?.firewall_name || $("policy-name").textContent,
            ok:!!data?.ok, rules:report?.original_rule_count || 0, error:detail.error, time:new Date().toISOString()};
        function commit() {
            if (storageAvailable) log = readHistory(log);
            log.runs++;
            log.success += Number(entry.ok);
            log.rules += entry.rules;
            log.tokens += data?.tokens?.length || 0;
            log.optimized += report?.optimized_rule_count || 0;
            log.entries = [entry,...log.entries].slice(0,100);
            save("history",log);
            renderHistory();
        }
        if (navigator.locks) navigator.locks.request("fwscript.history",commit);
        else commit();
    }
    window.addEventListener("storage", event => {
        if (event.key === "fwscript.history" || event.key === null) {
            log = readHistory(initialLog);
            renderHistory();
        }
    });
    document.addEventListener("compiler:status", ({detail}) => {
        state = detail.state;
        const engine = $("engine");
        engine.dataset.state = state;
        engine.querySelector("span").textContent = {idle:"Compiler ready",running:"Compiling",error:"Compiler error",success:"Run complete"}[state];
        $("console-wrap").hidden = state === "idle" || ["history","docs","settings"].includes(page);
        if (state === "idle") phases.slice(1).forEach(el => setNode(el,"idle"));
        if (detail.phase && ["running","error"].includes(state)) {
            const node = phases.find(el => el.dataset.node === detail.phase);
            if (node) setNode(node,state === "running" ? "running" : "failed");
        }
        if (state === "error") toast(detail.message,true);
    });
    const observer = new MutationObserver(() => {
        for (const item of $("progress-stages").children) {
            if (item.dataset.state) setNode(phases.find(el => el.dataset.node === item.dataset.stage),item.dataset.state);
        }
    });
    observer.observe($("progress-stages"),{subtree:true,attributes:true,attributeFilter:["data-state"]});
    document.addEventListener("compiler:finish", ({detail}) => {
        const data = detail.result;
        const outputs = {lexer:data?.tokens,parser:data?.ast,ast:data?.ast,ir:data?.ir,optimizer:data?.optimization,simulator:data?.simulation};
        for (const node of phases.slice(1)) {
            if (outputs[node.dataset.node]) setNode(node,"completed");
            else if (node.dataset.state === "running") setNode(node,"failed");
        }
        if (detail.endpoint === "/compile") recordRun(detail);
        if (data?.ok) toast($("parser-status").textContent);
        else toast(detail.error || "The compiler could not complete the run.",true);
    });

    source.addEventListener("input", () => { editor(); save("source",source.value); });
    source.addEventListener("scroll",syncScroll);
    for (const event of ["select","click","keyup"]) source.addEventListener(event,updateCursor);
    document.addEventListener("click", e => {
        const action = e.target.closest("[data-action]")?.dataset.action;
        if (action && !source.readOnly) {
            if (["new","sample","clear"].includes(action)) changeSource(action);
            if (action === "export") exportFile();
            if (action === "compile") $("compile-all-btn").click();
            if (action === "simulate") {
                go("simulator");
                $("packet-form").requestSubmit();
            }
        }
        const dropdown = document.querySelector(".menu");
        if (!e.target.closest(".menu") || e.target.closest(".menu button")) dropdown.open = false;
        if (e.target.closest(".nav-item") && mobile.matches) menu(false);
    });
    $("load-sample-btn").onclick = () => changeSource("sample");
    $("clear-editor-btn").onclick = () => changeSource("clear");
    $("reset-results-btn").onclick = () => confirmChange("Reset results?", "Clear the current compiler output and keep your policy and run history.", () => {
        document.dispatchEvent(new Event("workspace:reset")); toast("Results cleared.");
    });
    all("[data-view]").forEach(button => button.onclick = () => {
        const json = button.dataset.view === "json";
        $("tree-nodes").hidden = json;
        $("ast-json-output").hidden = !json;
        all("[data-view]").forEach(el => el.setAttribute("aria-pressed", String(el === button)));
    });
    $("copy-ir").onclick = async () => {
        try { await navigator.clipboard.writeText($("ir-json-output").textContent); toast("IR JSON copied."); }
        catch { toast("Clipboard unavailable. Select and copy the JSON output.",true); }
    };
    function resetPacketResult() { document.dispatchEvent(new Event("workspace:reset")); }
    all("[data-packets]").forEach(button => button.onclick = () => {
        const custom = button.dataset.packets === "custom";
        if ($("custom-fields").hidden === !custom) return;
        $("custom-fields").hidden = $("custom-fields").disabled = !custom;
        $("packet-note").textContent = custom ? "Evaluate one packet using the source address and destination port above." : "Evaluate five sample packets against the current policy.";
        all("[data-packets]").forEach(el => el.setAttribute("aria-pressed",String(el === button)));
        resetPacketResult();
    });
    $("packet-form").addEventListener("input", resetPacketResult);
    for (const key of ["dark","motion","wrap","size","font"]) {
        $("pref-" + key).onchange = e => setPref(key,e.target.type === "checkbox" ? e.target.checked : e.target.value);
    }
    $("reset-prefs").onclick = () => confirmChange("Reset preferences?", "Restore the default theme, editor and output settings.", () => {
        prefs = {...defaults}; applyPrefs(); save("preferences",prefs); toast("Default preferences restored.");
    });
    $("theme-toggle").onclick = () => setPref("dark",!prefs.dark);
    $("collapse").onclick = () => setPref("collapsed",!prefs.collapsed);
    $("mobile-menu").onclick = () => menu(true);
    function closeMenu() { menu(false); $("mobile-menu").focus(); }
    $("scrim").onclick = closeMenu;
    $("close-menu").onclick = closeMenu;
    document.querySelector(".skip").onclick = event => {
        event.preventDefault();
        $("main").focus();
    };
    document.addEventListener("keydown", e => {
        if (e.key === "Escape" && document.body.classList.contains("mobile-open")) { menu(false); $("mobile-menu").focus(); }
        if (e.key === "Escape") document.querySelector(".menu").open = false;
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && page === "editor" && !$("confirmation").open) {
            e.preventDefault(); $("compile-all-btn").click();
        }
    });
    mobile.addEventListener("change", () => menu(false));
    window.addEventListener("hashchange", () => navigate());
    const savedSource = read("source",source.defaultValue);
    if (typeof savedSource === "string") source.value = savedSource;
    applyPrefs(); editor(); renderHistory(); navigate(false);
});

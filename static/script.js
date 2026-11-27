// script.js - Frontend logic for FWScript Lexer, Parser, IR, Optimizer, and Simulator

document.addEventListener("DOMContentLoaded", () => {
    const sourceInput = document.getElementById("source-code");
    const runLexerBtn = document.getElementById("run-lexer-btn");
    const generateAstBtn = document.getElementById("generate-ast-btn");
    const runParserBtn = document.getElementById("run-parser-btn");
    const generateIrBtn = document.getElementById("generate-ir-btn");
    const optimizeRulesBtn = document.getElementById("optimize-rules-btn");
    const compileAllBtn = document.getElementById("compile-all-btn");
    const simulationMode = document.getElementById("simulation-mode");

    const parserStatus = document.getElementById("parser-status");
    const phaseConsole = document.getElementById("phase-console");
    const compileProgress = document.getElementById("compile-progress");
    const progressMeter = document.getElementById("progress-meter");
    const progressValue = document.getElementById("progress-value");
    const progressStages = Array.from(document.getElementById("progress-stages").children);
    const syntaxErrorsSection = document.getElementById("syntax-errors-section");
    const errorBox = document.getElementById("error-box");

    const astHint = document.getElementById("ast-hint");
    const astViews = document.getElementById("ast-views");
    const astTreeOutput = document.getElementById("ast-tree-output");
    const astJsonOutput = document.getElementById("ast-json-output");

    const irHint = document.getElementById("ir-hint");
    const irPanel = document.getElementById("ir-panel");
    const irJsonOutput = document.getElementById("ir-json-output");

    const optimizationHint = document.getElementById("optimization-hint");
    const optimizationContent = document.getElementById("optimization-content");
    const optimizationSummary = document.getElementById("optimization-summary");
    const optimizationMessages = document.getElementById("optimization-messages");
    const originalRulesList = document.getElementById("original-rules-list");
    const optimizedRulesList = document.getElementById("optimized-rules-list");
    const duplicateRulesList = document.getElementById("duplicate-rules-list");
    const shadowedRulesList = document.getElementById("shadowed-rules-list");

    const simulatorHint = document.getElementById("simulator-hint");
    const simulatorTableWrapper = document.getElementById("simulator-table-wrapper");
    const simulatorTableBody = document.getElementById("simulator-table-body");

    const resultsHint = document.getElementById("results-hint");
    const tableWrapper = document.getElementById("table-wrapper");
    const tokenTableBody = document.getElementById("token-table-body");

    const phaseLabels = {
        lexer: "Lexical Analysis Running...",
        parser: "Syntax Analysis Running...",
        ast: "Building Abstract Syntax Tree...",
        ir: "Generating Intermediate Representation...",
        optimizer: "Optimizing Firewall Rules...",
        simulator: "Simulating Network Traffic...",
    };

    function setStatus(state, message, phase = "") {
        phaseConsole.className = `phase-console status-box status-${state}`;
        phaseConsole.dataset.phase = phase;
        if (parserStatus.textContent !== message) parserStatus.textContent = message;
        document.dispatchEvent(new CustomEvent("compiler:status", { detail: { state, message, phase } }));
    }

    function setProgress(value) {
        progressMeter.value = value;
        progressValue.textContent = `${value}%`;
    }

    function clearProgress() {
        compileProgress.classList.add("hidden");
        setProgress(0);
        for (const item of progressStages) {
            delete item.dataset.state;
            item.removeAttribute("aria-current");
        }
    }

    function showError(message) {
        errorBox.textContent = message;
        syntaxErrorsSection.classList.remove("hidden");
    }

    function clearError() {
        errorBox.textContent = "";
        syntaxErrorsSection.classList.add("hidden");
    }

    function clearAst() {
        astViews.classList.add("hidden");
        astHint.classList.remove("hidden");
        astTreeOutput.textContent = "";
        astJsonOutput.textContent = "";
        document.getElementById("tree-nodes").replaceChildren();
        document.getElementById("parse-summary").textContent = "Run the parser to check this policy.";
    }

    function renderAst(astTree, astJson) {
        astHint.classList.add("hidden");
        astTreeOutput.textContent = astTree;
        astJsonOutput.textContent = JSON.stringify(astJson, null, 2);
        astViews.classList.remove("hidden");
        document.getElementById("parse-summary").textContent =
            `Valid syntax · ${astJson.firewall_name} · ${astJson.rules.length} rules`;
        function branch(parent, label, open) {
            const node = document.createElement("details");
            node.open = open;
            const summary = document.createElement("summary");
            summary.textContent = label;
            node.append(summary);
            parent.append(node);
            return node;
        }
        function leaf(parent, text) {
            const line = document.createElement("p");
            line.textContent = text;
            parent.append(line);
        }
        const root = branch(document.getElementById("tree-nodes"), astJson.firewall_name, true);
        astJson.rules.forEach((rule, index) => {
            const label = rule.rule_kind === "ip" ? `IP ${rule.ip_address}` : `${rule.protocol} PORT ${rule.port}`;
            const node = branch(root, `${index + 1}. ${rule.action} ${label}`, false);
            Object.entries(rule).forEach(([key, value]) => leaf(node, `${key}: ${value}`));
        });
        leaf(root, `Default policy: ${astJson.default_policy ?? "implicit DENY"}`);
    }

    function clearIr() {
        document.getElementById("copy-ir").disabled = true;
        irPanel.classList.add("hidden");
        irHint.classList.remove("hidden");
        irJsonOutput.textContent = "";
    }

    function renderIr(ir) {
        document.getElementById("copy-ir").disabled = false;
        irHint.classList.add("hidden");
        irJsonOutput.textContent = JSON.stringify(ir, null, 2);
        irPanel.classList.remove("hidden");
    }

    function clearOptimization() {
        optimizationContent.classList.add("hidden");
        optimizationHint.classList.remove("hidden");
        optimizationSummary.innerHTML = "";
        optimizationMessages.innerHTML = "";
        originalRulesList.innerHTML = "";
        optimizedRulesList.innerHTML = "";
        duplicateRulesList.innerHTML = "";
        shadowedRulesList.innerHTML = "";
    }

    function formatRuleText(rule) {
        if (rule.type === "PROTOCOL") {
            return `${rule.action} ${rule.protocol} PORT ${rule.port}`;
        }
        return `${rule.action} IP ${rule.ip}`;
    }

    function fillList(container, items, emptyText) {
        container.innerHTML = "";
        if (!items || items.length === 0) {
            const li = document.createElement("li");
            li.textContent = emptyText;
            container.appendChild(li);
            return;
        }
        items.forEach((text) => {
            const li = document.createElement("li");
            li.textContent = text;
            container.appendChild(li);
        });
    }

    function renderOptimization(optimization) {
        const report = optimization.report;
        optimizationHint.classList.add("hidden");
        optimizationSummary.innerHTML = "";

        const stats = [
            ["Original Rules", report.original_rule_count],
            ["Optimized Rules", report.optimized_rule_count],
            ["Duplicates Removed", report.duplicate_rules_removed],
            ["Shadowed Detected", report.shadowed_rules_detected],
        ];
        stats.forEach(([label, value]) => {
            const card = document.createElement("div");
            card.className = "opt-stat";
            const labelEl = document.createElement("span");
            labelEl.className = "opt-stat-label";
            labelEl.textContent = label;
            const valEl = document.createElement("span");
            valEl.className = "opt-stat-value";
            valEl.textContent = String(value);
            card.appendChild(labelEl);
            card.appendChild(valEl);
            optimizationSummary.appendChild(card);
        });

        fillList(optimizationMessages, report.messages, "No optimization messages.");
        fillList(
            originalRulesList,
            (optimization.original_ir.rules || []).map(formatRuleText),
            "No rules."
        );
        fillList(
            optimizedRulesList,
            (optimization.optimized_ir.rules || []).map(formatRuleText),
            "No rules."
        );
        fillList(
            duplicateRulesList,
            (report.duplicate_rules || []).map((d) => d.message),
            "No duplicate rules found."
        );
        fillList(
            shadowedRulesList,
            (report.shadowed_rules || []).map((s) => s.message),
            "No shadowed rules found."
        );

        optimizationContent.classList.remove("hidden");
    }

    function clearSimulation() {
        simulatorTableWrapper.classList.add("hidden");
        simulatorHint.classList.remove("hidden");
        simulatorTableBody.innerHTML = "";
    }

    function renderSimulation(results) {
        simulatorHint.classList.add("hidden");
        simulatorTableBody.innerHTML = "";

        results.forEach((item) => {
            const row = document.createElement("tr");

            const numCell = document.createElement("td");
            numCell.textContent = String(item.packet_number);

            const protoCell = document.createElement("td");
            protoCell.textContent = item.protocol;

            const portCell = document.createElement("td");
            portCell.textContent = String(item.port);

            const ipCell = document.createElement("td");
            ipCell.className = "token-value";
            ipCell.textContent = item.source_ip;

            const decisionCell = document.createElement("td");
            const badge = document.createElement("span");
            badge.className = `decision-badge ${
                item.decision === "ALLOW" ? "decision-allow" : "decision-deny"
            }`;
            badge.textContent = item.decision;
            decisionCell.appendChild(badge);

            const ruleCell = document.createElement("td");
            ruleCell.className = "token-value";
            ruleCell.textContent = item.matching_rule;

            const expCell = document.createElement("td");
            expCell.textContent = item.explanation;

            row.appendChild(numCell);
            row.appendChild(protoCell);
            row.appendChild(portCell);
            row.appendChild(ipCell);
            row.appendChild(decisionCell);
            row.appendChild(ruleCell);
            row.appendChild(expCell);
            simulatorTableBody.appendChild(row);
        });

        simulatorTableWrapper.classList.remove("hidden");
    }

    function clearTokens() {
        tableWrapper.classList.add("hidden");
        resultsHint.classList.remove("hidden");
        tokenTableBody.innerHTML = "";
    }

    function renderTokens(tokens) {
        tokenTableBody.innerHTML = "";
        resultsHint.classList.add("hidden");

        if (tokens.length === 0) {
            const row = document.createElement("tr");
            const cell = document.createElement("td");
            cell.colSpan = 5;
            cell.textContent = "No tokens found (input is empty or whitespace only).";
            row.appendChild(cell);
            tokenTableBody.appendChild(row);
            tableWrapper.classList.remove("hidden");
            return;
        }

        tokens.forEach((token, index) => {
            const row = document.createElement("tr");

            const numCell = document.createElement("td");
            numCell.textContent = String(index + 1);

            const typeCell = document.createElement("td");
            typeCell.className = "token-type";
            typeCell.textContent = token.type;

            const valueCell = document.createElement("td");
            valueCell.className = "token-value";
            valueCell.textContent = token.value;

            const lineCell = document.createElement("td");
            lineCell.textContent = String(token.line);

            const colCell = document.createElement("td");
            colCell.textContent = String(token.column);

            row.appendChild(numCell);
            row.appendChild(typeCell);
            row.appendChild(valueCell);
            row.appendChild(lineCell);
            row.appendChild(colCell);
            tokenTableBody.appendChild(row);
        });

        tableWrapper.classList.remove("hidden");
    }

    function setBusy(busy) {
        document.querySelectorAll("[data-compiler]").forEach((button) => {
            button.disabled = busy;
        });
        sourceInput.readOnly = busy;
        simulationMode.disabled = busy;
        document.getElementById("custom-fields").disabled = busy || document.getElementById("custom-fields").hidden;
    }

    function clearCompilerOutput() {
        clearTokens();
        clearAst();
        clearIr();
        clearOptimization();
        clearSimulation();
    }

    function resetResults(message) {
        clearCompilerOutput();
        clearError();
        clearProgress();
        setStatus("idle", message);
    }

    function handleFailure(data) {
        if (Array.isArray(data.tokens)) {
            renderTokens(data.tokens);
        }
        const stageLabels = {
            lexer: "Lexical analysis failed.",
            parser: "Syntax analysis failed.",
            request: "Invalid compiler request.",
            timeout: "Compiler timed out.",
            server: "Server error.",
        };
        const active = progressStages.find(item => item.dataset.state === "running");
        if (active) {
            active.dataset.state = "failed";
            active.removeAttribute("aria-current");
        }
        setStatus("error", stageLabels[data.stage] || "Compilation failed.", data.phase || data.stage);
        showError(data.error || "An error occurred.");
        if (data.stage === "parser") document.getElementById("parse-summary").textContent = data.error;
    }

    const resultFields = {
        "/lex": ["tokens"],
        "/parse": ["tokens", "ast", "ast_tree"],
        "/ir": ["tokens", "ast", "ast_tree", "ir"],
        "/optimize": ["tokens", "ast", "ast_tree", "ir", "optimization"],
        "/simulate": ["tokens", "ast", "ast_tree", "ir", "optimization", "simulation", "mode"],
        "/compile": ["tokens", "ast", "ast_tree", "ir", "optimization", "simulation", "mode"],
    };

    async function readProgress(response) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let completed = 0;
        let result;

        function acceptRecord(line) {
            const record = JSON.parse(line);
            const current = progressStages[completed];
            if (result) throw new Error("Unexpected record after result.");
            if (record.event === "result" && (record.data?.ok === false || completed === progressStages.length)) {
                result = record.data;
            } else if (!current || current.dataset.stage !== record.phase) {
                throw new Error("Unexpected compiler phase.");
            } else if (record.event === "running" && !current.dataset.state) {
                document.dispatchEvent(new CustomEvent("compiler:phase", {detail: {phase: record.phase, state: "Running"}}));
                current.dataset.state = "running";
                current.setAttribute("aria-current", "step");
                setStatus("running", phaseLabels[record.phase], record.phase);
            } else if (record.event === "completed" && current.dataset.state === "running") {
                document.dispatchEvent(new CustomEvent("compiler:phase", {detail: {phase: record.phase, state: "Completed"}}));
                current.dataset.state = "completed";
                current.removeAttribute("aria-current");
                completed += 1;
                setProgress(Math.min(99, Math.floor(completed * 100 / progressStages.length)));
            } else {
                throw new Error("Invalid compiler progress record.");
            }
        }

        try {
            while (true) {
                const { value, done } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
                let newline = buffer.indexOf("\n");
                while (newline !== -1) {
                    acceptRecord(buffer.slice(0, newline));
                    buffer = buffer.slice(newline + 1);
                    newline = buffer.indexOf("\n");
                }
            }
            buffer += decoder.decode();
            if (buffer || !result) throw new Error("The progress response ended early.");
            return result;
        } finally {
            await reader.cancel();
        }
    }

    async function runStage(endpoint, phase, successMessage) {
        if (sourceInput.readOnly) return;
        const source = sourceInput.value;
        resetResults("");
        document.dispatchEvent(new CustomEvent("compiler:start", {detail: {endpoint, phase, source}}));
        if (!source.trim()) {
            setStatus("error", "Source code is empty.");
            showError("Enter FWScript source code or click Load Sample.");
            return;
        }

        const payload = { source };
        const compileAll = endpoint === "/compile";
        const usesSimulationMode = compileAll || endpoint === "/simulate";
        if (usesSimulationMode) payload.mode = simulationMode.value;
        if (endpoint === "/simulate" && !document.getElementById("custom-fields").hidden) {
            payload.packet = {
                protocol: document.getElementById("protocol").value,
                source_ip: document.getElementById("source-ip").value.trim(),
                port: Number(document.getElementById("dest-port").value),
            };
        }
        let outcome = null;

        setBusy(true);
        const trigger = compileAll ? compileAllBtn : {
            lexer: runLexerBtn, parser: runParserBtn, ast: generateAstBtn, ir: generateIrBtn,
            optimizer: optimizeRulesBtn, simulator: document.getElementById("run-simulation-btn")
        }[phase];
        const triggers = compileAll ? [trigger, ...document.querySelectorAll('[data-action="compile"]')] : [trigger];
        triggers.forEach(button => button.setAttribute("aria-busy", "true"));
        if (compileAll) compileProgress.classList.remove("hidden");
        setStatus("running", phaseLabels[phase], phase);

        let response;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 60_000);
        try {
            response = await fetch(endpoint, {
                signal: controller.signal,
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Accept: compileAll ? "application/x-ndjson" : "application/json",
                },
                body: JSON.stringify(payload),
            });
            const contentType = response.headers.get("content-type") || "";
            const streamed = compileAll && contentType.includes("application/x-ndjson");
            if (!streamed && !contentType.includes("application/json")) throw new Error("Expected JSON.");
            const data = streamed ? await readProgress(response) : await response.json();
            if (data?.ok === false && (streamed || !response.ok) && typeof data.error === "string") {
                outcome = data;
                handleFailure(data);
                return;
            }
            if (!response.ok || data?.ok !== true ||
                !resultFields[endpoint].every((field) => data[field] != null) ||
                !Array.isArray(data.tokens) ||
                (usesSimulationMode && (!Array.isArray(data.simulation) || data.mode !== payload.mode))) {
                throw new Error("Expected a complete compiler result.");
            }

            renderTokens(data.tokens);
            if (data.ast) renderAst(data.ast_tree, data.ast);
            if (data.ir) renderIr(data.ir);
            if (data.optimization) renderOptimization(data.optimization);
            if (data.simulation) renderSimulation(data.simulation);
            const parsed = data.ast ? `Parsed firewall '${data.ast.firewall_name}'. ` : "";
            const message = successMessage(data);
            if (compileAll) setProgress(100);
            outcome = data;
            setStatus("success", parsed + message);
        } catch {
            clearCompilerOutput();
            if (controller.signal.aborted) {
                handleFailure({stage: "timeout", error: "The compiler timed out after 60 seconds. Try again."});
            } else if (response) {
                handleFailure({ stage: "server", error: `Unexpected server response (HTTP ${response.status}). Please try again.` });
            } else {
                setStatus("error", "Request failed.");
                showError("Check that the Flask server is running and try again.");
            }
        } finally {
            clearTimeout(timeout);
            triggers.forEach(button => button.removeAttribute("aria-busy"));
            document.dispatchEvent(new CustomEvent("compiler:finish", { detail: {
                endpoint, phase, source, result: outcome, error: errorBox.textContent
            }}));
            setBusy(false);
        }
    }

    compileAllBtn.addEventListener("click", () => runStage("/compile", "lexer", (data) =>
        `Compilation complete. Simulated ${data.simulation.length} packets using ${data.mode} rules.`));
    runLexerBtn.addEventListener("click", () => runStage("/lex", "lexer", (data) =>
        `Lexer completed successfully. Generated ${data.tokens.length} tokens.`));
    runParserBtn.addEventListener("click", () => runStage("/parse", "parser", (data) =>
        `Parser completed successfully. Found ${data.ast.rules.length} rules.`));
    generateAstBtn.addEventListener("click", () => runStage("/parse", "ast", (data) =>
        `AST completed successfully. Generated a tree with ${data.ast.rules.length} rules.`));
    generateIrBtn.addEventListener("click", () => runStage("/ir", "ir", (data) =>
        `IR completed successfully. Generated ${data.ir.rules.length} rules.`));
    optimizeRulesBtn.addEventListener("click", () => runStage("/optimize", "optimizer", (data) => {
        const report = data.optimization.report;
        return `Optimization completed successfully. Kept ${report.optimized_rule_count} of ${report.original_rule_count} rules.`;
    }));
    document.getElementById("packet-form").addEventListener("submit", (event) => {
        event.preventDefault();
        runStage("/simulate", "simulator", (data) =>
            `Simulation completed successfully. Evaluated ${data.simulation.length} packets using ${data.mode} rules.`);
    });

    sourceInput.addEventListener("input", () => resetResults("Source changed. Run a compiler stage to update results."));
    document.addEventListener("workspace:reset", () => resetResults("Results cleared."));
});

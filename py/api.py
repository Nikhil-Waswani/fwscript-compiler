"""Flask-free copy of the FWScript request logic, for running in the browser."""
from ipaddress import IPv4Address
from json import dumps, loads

from ir import generate_ir
from lexer import LexerError, tokenize
from optimizer import optimize_ir
from parser import ParserError, format_ast_tree, parse
from simulator import simulate_traffic

PHASES = ("lexer", "parser", "ast", "ir", "optimizer", "simulator")
SERVER_ERROR = "The server could not finish this request. Please try again."
ROUTES = {"/lex": "lexer", "/parse": "ast", "/ir": "ir", "/optimize": "optimizer",
          "/compile": "simulator", "/simulate": "simulator"}


def _compile(source, last_phase, mode, packet=None):
    result = {"ok": True}
    for phase in PHASES:
        yield {"event": "running", "phase": phase}
        try:
            if phase == "lexer":
                tokens = tokenize(source)
                result["tokens"] = [t.to_dict() for t in tokens]
            elif phase == "parser":
                program = parse(tokens, source)
            elif phase == "ast":
                result.update(ast=program.to_dict(), ast_tree=format_ast_tree(program))
            elif phase == "ir":
                result["ir"] = generate_ir(program)
            elif phase == "optimizer":
                result["optimization"] = optimize_ir(result["ir"])
            else:
                target = result["optimization"]["optimized_ir"] if mode == "optimized" else result["ir"]
                sim = simulate_traffic(target) if packet is None else simulate_traffic(target, [packet])
                result.update(mode=mode, simulated_ir=target, simulation=sim)
        except (LexerError, ParserError) as error:
            d = {"ok": False, "stage": phase, "error": str(error), "line": error.line, "column": error.column}
            if phase == "parser":
                d["tokens"] = result["tokens"]
            yield {"event": "result", "data": d}
            return
        yield {"event": "completed", "phase": phase}
        if phase == last_phase:
            break
    yield {"event": "result", "data": result}


def _err(status, stage, msg):
    return status, "application/json", dumps({"ok": False, "stage": stage, "error": msg})


def handle(path, body, ndjson):
    """Return (status, content_type, body_text)."""
    last_phase = ROUTES.get(path)
    if last_phase is None:
        return _err(404, "request", "Unknown endpoint.")
    try:
        data = loads(body)
    except Exception:
        data = None
    if not isinstance(data, dict):
        return _err(400, "request", "JSON body must be an object.")
    source = data.get("source")
    if not isinstance(source, str):
        return _err(400, "request", "Source code must be a string.")
    mode = data.get("mode", "original")
    if last_phase == "simulator" and mode not in ("original", "optimized"):
        return _err(400, "request", "Simulation mode must be 'original' or 'optimized'.")
    packet = data.get("packet")
    if "packet" in data:
        if path != "/simulate" or not isinstance(packet, dict):
            return _err(400, "request", "Provide a packet object to /simulate.")
        if packet.get("protocol") not in ("TCP", "UDP"):
            return _err(400, "request", "Choose TCP or UDP.")
        port = packet.get("port")
        if type(port) is not int or not 0 <= port <= 65535:
            return _err(400, "request", "Destination port must be an integer from 0 to 65535.")
        try:
            address = packet.get("source_ip")
            if not isinstance(address, str):
                raise ValueError
            IPv4Address(address)
        except ValueError:
            return _err(400, "request", "Enter a valid IPv4 source address.")
        packet = {"source_ip": address, "port": port, "protocol": packet["protocol"]}

    if ndjson:
        lines, phase = [], None
        try:
            for ev in _compile(source, last_phase, mode, packet):
                if ev["event"] == "running":
                    phase = ev["phase"]
                lines.append(dumps(ev) + "\n")
        except Exception:
            lines.append(dumps({"event": "result", "data": {"ok": False, "stage": "server",
                                                             "phase": phase, "error": SERVER_ERROR}}) + "\n")
        return 200, "application/x-ndjson", "".join(lines)
    try:
        for ev in _compile(source, last_phase, mode, packet):
            if ev["event"] == "result":
                r = ev["data"]
                return (200 if r["ok"] else 400), "application/json", dumps(r)
    except Exception:
        return _err(500, "server", SERVER_ERROR)

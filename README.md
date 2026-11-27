# FWScript

FWScript is a small compiler for writing firewall rules in a simple language.
It has a web dashboard that shows each compiler stage.

## Features
- Lexer (regex-based) and recursive-descent parser
- AST and intermediate representation (IR)
- Rule optimizer
- Traffic simulator (test TCP/UDP packets against rules)
- 3D compiler visualizer
- Runs in the browser, so it can be hosted on Netlify

## Example
FIREWALL MyNetwork {
    ALLOW TCP PORT 443;
    DENY IP 192.168.1.50;
    DEFAULT DENY;
}

## Tech
Python, Flask, JavaScript, Three.js

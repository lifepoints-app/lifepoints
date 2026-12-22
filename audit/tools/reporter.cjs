// Jest-Reporter für probe.mjs: schreibt Status, Meldung und gescheiterte Testzeile je Test nach PROBE_OUT.
// Jests eigenes --json bricht ab, wenn eine Meldung React-Elemente mit Zirkelbezug enthält.
const fs = require("fs");

module.exports = class {
  onRunComplete(_contexts, results) {
    const file = results.testResults[0];
    const source = fs.readFileSync(file.testFilePath, "utf8").split("\n");
    const clean = (message) => message.replace(/\x1b\[\d+m/g, "");
    const failedLine = (message) => {
      const frame = message.split("\n").find((line) => line.includes(file.testFilePath));
      const line = frame?.match(/:(\d+):\d+\)?$/)?.[1];
      return line ? `${line}: ${source[line - 1].trim()}` : null;
    };
    const tests = file.testResults.map((test) => {
      const messages = test.failureMessages.map(clean);
      return {
        titel: test.fullName,
        status: test.status,
        fehler: messages.map((message) => message.split("\n    at ")[0].slice(0, 600)),
        zeile: messages.length > 0 ? failedLine(messages[0]) : null
      };
    });
    const suite = tests.length > 0 ? null : clean(String(file.failureMessage || "")).slice(0, 800);
    fs.writeFileSync(process.env.PROBE_OUT, JSON.stringify({ suite, tests }));
  }
};

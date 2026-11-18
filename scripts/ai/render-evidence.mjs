import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { format } from "prettier";

const root = "docs/implementation/evidence/COP";
const data = JSON.parse(readFileSync(`${root}/provider-smoke.json`, "utf8"));
const escape = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const rows = data
  .map(
    (item) =>
      `<article><div class="tag">API REAL · ${escape(item.provider)}</div><h2>${escape(item.model)}</h2><p class="metrics">${item.elapsedMs} ms · ${item.inputTokens} tokens entrada / ${item.outputTokens} saída</p><p>${escape(item.case)}</p>${item.traces?.map((trace) => `<div class="trace"><strong>${escape(trace.name)}</strong><code>${escape(trace.callId)}</code><pre>${escape(trace.arguments)}</pre><p>Handler executado · ${trace.elapsedMs} ms</p></div>`).join("") ?? ""}<blockquote>${escape(item.text)}</blockquote></article>`,
  )
  .join("");
const html = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>jabotiOS · Evidências reais do copiloto</title><style>*{box-sizing:border-box}body{margin:0;background:#f1f1e9;color:#253a30;font:16px/1.5 system-ui}main{max-width:1160px;margin:auto;padding:48px}header{margin-bottom:28px}h1{font-size:40px;line-height:1.1;margin:12px 0}h2{font-size:22px;margin:8px 0}.label{letter-spacing:.16em;font-size:12px;font-weight:700}.notice{border-left:4px solid #b88232;background:#fff7e6;padding:16px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:20px}article{border:1px solid #d4dacd;background:white;border-radius:16px;padding:24px}.tag{font-size:11px;font-weight:700;letter-spacing:.08em;color:#386d4b}.metrics{font-size:13px;color:#5a6d60}.trace{padding:12px;background:#f2f5f0;border-radius:8px;font-size:13px;margin:14px 0}code{display:block;overflow-wrap:anywhere;font-size:11px;color:#617368}pre{white-space:pre-wrap;overflow-wrap:anywhere}blockquote{border-left:3px solid #477658;margin:18px 0 0;padding-left:14px;white-space:pre-wrap}footer{margin-top:24px;font-size:13px}</style><main><header><div class="label">JABOTIOS / COPILOTO EXPERIMENTAL / 29 OUT 2026</div><h1>Chamadas reais.<br>Execução verificável.</h1><p>35 testes focados com mocks + 7 testes reais de PostgreSQL/RLS aprovados.</p><div class="notice">Relatório visual dos testes de API. Esta captura NÃO é uma prova da interface autenticada. A validação de navegador permanece para a parte 2.</div></header><section class="grid">${rows}</section><footer>Fonte: provider-smoke.json · dados exclusivamente sintéticos · sem chaves ou sessões · tempos são amostras, não benchmarks.<br>Sem novas tabelas/migrations. Nenhum merge, push ou deploy.</footer></main></html>`;
const file = resolve(`${root}/api-evidence.html`);
writeFileSync(file, await format(html, { parser: "html" }));
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1240, height: 1000 },
    deviceScaleFactor: 1,
  });
  await page.goto(pathToFileURL(file).href);
  await page.screenshot({ path: `${root}/api-evidence.png`, fullPage: true });
} finally {
  await browser.close();
}
console.log(
  "Synthetic API evidence rendered; this is not an authenticated application screenshot.",
);

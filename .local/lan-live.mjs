import { certificates, gateway } from "../scripts/dev/lan-preview.mjs";
const host = "192.168.100.15",
  origin = `https://${host}:3253`;
const tls = certificates(process.env.TEMP + "/jabotios-lan-d515", host);
const server = gateway({
  tls,
  origin,
  application: "http://127.0.0.1:3300",
  provider: "http://127.0.0.1:65421",
});
server.listen(3253, host, () =>
  console.log(origin + " /__lan/ca.cer " + tls.fingerprint),
);

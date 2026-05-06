/**
 * Sample Clash YAML used by the integration tests. Kept as a TS module
 * (instead of a `?raw` import) because the Cloudflare Workers vitest pool
 * doesn't support the Vite `?raw` query suffix.
 */
export const sampleClashYaml = `proxies:
  - name: '🇰🇿 Алматы, Казахстан, Extra'
    type: vless
    server: cdn4.example.com
    port: 8443
    uuid: 11111111-1111-1111-1111-111111111111
    tls: true
    udp: true

  - name: '🇩🇪 Берлин, Германия, Extra Whitelist#1(MTS)'
    type: vless
    server: cdn-de.example.com
    port: 443
    uuid: 22222222-2222-2222-2222-222222222222
    tls: true
    network: tcp

  - name: '🇫🇮 Хельсинки, Финляндия, Extra Whitelist#3(Megafon)'
    type: vless
    server: cdn-fi.example.com
    port: 443
    uuid: 33333333-3333-3333-3333-333333333333
    tls: true

  - name: '🇷🇺 Россия, Extra Whitelist(Yota)'
    type: vless
    server: 95.163.251.8
    port: 443
    uuid: 44444444-4444-4444-4444-444444444444
    tls: true
`;

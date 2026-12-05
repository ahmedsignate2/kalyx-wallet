import { carriesAddress, clearNetEntries, installNetWatch, netEntries } from './netWatch';

describe('observateur réseau (audit dev)', () => {
  it('repère une adresse du wallet dans une URL ou un corps, sans casse pour EVM', () => {
    const list = ['0x7411b6a0b4df0f3a0bab9fe2c5d5cb47ddbdb69b', 'ELXEfiAgWHeee5WXHuAtNoBsBPyJpsguKc5dF8dut9Xf'];
    expect(carriesAddress('https://x.io/a?addr=0x7411B6A0B4DF0F3A0BAB9FE2C5D5CB47DDBDB69B', list)).toBe(true);
    expect(carriesAddress('{"params":["ELXEfiAgWHeee5WXHuAtNoBsBPyJpsguKc5dF8dut9Xf"]}', list)).toBe(true);
    expect(carriesAddress('https://api.coingecko.com/simple/price?ids=bitcoin', list)).toBe(false);
  });
  it('note hôte, chemin sans valeurs, statut ; ne garde aucun corps', async () => {
    const fake = jest.fn(async () => ({ status: 200 }) as Response);
    (globalThis as { fetch: unknown }).fetch = fake;
    installNetWatch(() => ['ELXEfiAgWHeee5WXHuAtNoBsBPyJpsguKc5dF8dut9Xf']);
    clearNetEntries();
    await fetch('https://rpc.example.com/v1?key=SECRET123&addr=ELXEfiAgWHeee5WXHuAtNoBsBPyJpsguKc5dF8dut9Xf', { method: 'POST', body: '{}' });
    const [e] = netEntries();
    expect(e).toMatchObject({ host: 'rpc.example.com', path: '/v1?key=…&addr=…', status: 200, carriesAddress: true, method: 'POST' });
    expect(JSON.stringify(e)).not.toMatch(/SECRET123/);
  });
});

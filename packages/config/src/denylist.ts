export const denylist: { address: `0x${string}`; what: string; why: string }[] = [
  { address: "0x6a45E05B82FE3cA90e92a8b6801E27d38F41D101", what: "\"WBTC\" with 18 decimals", why: "Impostor WBTC (real WBTC has 8 decimals)." },
  { address: "0xd3FCec4E6C6bF5D7369A912Dd52AB810F9b266d1", what: "cbBTC, supply = 1 raw unit", why: "Empty, confusable with live cbBTC." },
  { address: "0x3bde42a1da8f1d95564f2c4a51a0cf73a725674c", what: "\"USD₮0\" from old notes", why: "No code on 4663." },
  { address: "0x1c8a973a8788C4A57371BEd1611830a83FD580F4", what: "GME look-alike", why: "Not Robinhood-issued (V12 pending; denied regardless)." },
  { address: "0xFED508E349C47F669E57c1A1Ba476E5E0e6b918e", what: "DJT look-alike", why: "Not Robinhood-issued (V12 pending; denied regardless)." },
  { address: "0xC7C2a1DbA2d58354F4DE66869D607BEC64Cfdff7", what: "GME/DJT look-alike", why: "Not Robinhood-issued (V12 pending; denied regardless)." },
];
export const isDenied = (a: string) => denylist.some((d) => d.address.toLowerCase() === a.toLowerCase());

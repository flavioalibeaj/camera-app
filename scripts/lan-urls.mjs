// Prints the addresses a phone on the same Wi-Fi can use to reach this PC.
// Run automatically by `npm run dev:https`.
//
// Why not just "localhost"? On the phone, localhost means the phone itself.
// The phone must use the PC's address on your local network (LAN), e.g. 192.168.1.23.
import { networkInterfaces } from 'node:os';

const PORT = process.env.PORT_CLIENT ?? 4200;
// Adapters that exist on the PC but that your phone can't reach.
const VIRTUAL = /(vethernet|wsl|hyper-v|virtualbox|vmware|docker|vbox|loopback|bluetooth|tailscale|zerotier)/i;

const addresses = Object.entries(networkInterfaces())
  .filter(([name]) => !VIRTUAL.test(name))
  .flatMap(([name, infos = []]) =>
    infos.filter((i) => i.family === 'IPv4' && !i.internal).map((i) => ({ name, address: i.address })),
  );

console.log('');
if (addresses.length === 0) {
  console.log('📱 No LAN address found. Is this PC connected to Wi-Fi or Ethernet?');
} else {
  console.log('📱 Open on your phone (same Wi-Fi), then accept the certificate warning:');
  for (const { name, address } of addresses) {
    console.log(`   https://${address}:${PORT}/call   (${name})`);
  }
  console.log('   Open the same address on this PC too, so copied room links work on the phone.');
}
console.log('');

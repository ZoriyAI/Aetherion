import { isIPv4 } from 'node:net';

export function permittedPeer(peer, subnet) {
  const address = peer?.replace(/^::ffff:/i, '');
  return !!address && isIPv4(address) && subnet.check(address, 'ipv4');
}

export function jvmEnvironment({ PATH, HOME, JAVA_HOME }) {
  return { PATH, HOME, ...(JAVA_HOME ? { JAVA_HOME } : {}), LANG: 'C.UTF-8', JAVA_OPTS: '-Xmx192m' };
}

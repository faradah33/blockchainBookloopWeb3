import { randomBytes, scryptSync } from 'node:crypto';

const input = process.stdin;
if (!input.isTTY || typeof input.setRawMode !== 'function') {
  throw new Error('Run this command in an interactive terminal to enter the password privately.');
}

let password = '';
process.stdout.write('Enter account password (input hidden): ');
input.setRawMode(true);
input.resume();

input.on('data', (chunk) => {
  for (const character of chunk.toString('utf8')) {
    if (character === '\u0003') {
      input.setRawMode(false);
      process.stdout.write('\nCancelled.\n');
      process.exit(1);
    }
    if (character === '\r' || character === '\n') {
      input.setRawMode(false);
      input.pause();
      const salt = randomBytes(16);
      const hash = scryptSync(password, salt, 32);
      password = '';
      process.stdout.write(`\n${salt.toString('hex')}:${hash.toString('hex')}\n`);
      process.exit(0);
    }
    if (character === '\u007f' || character === '\b') {
      password = password.slice(0, -1);
    } else if (character >= ' ') {
      password += character;
    }
  }
});

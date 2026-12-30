/** Pemakaian: npm run reset-password -- <email> */
import { resetPassword } from '../lib/accounts.js';

const email = process.argv[2];
if (!email) {
  console.error('Pemakaian: npm run reset-password -- <email>');
  process.exit(1);
}
try {
  const password = await resetPassword(email);
  console.log(`Kata sandi sementara untuk ${email}: ${password}\nSemua perangkatnya sudah dikeluarkan. Ganti kata sandi ini setelah masuk.`);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

/** Dijalankan Vercel saat deploy: mengunduh data artikel yang ditarik supaya ikut terpasang bersama servernya. */
import { bundleRetractions } from '../lib/retractions.js';

try {
  await bundleRetractions();
  console.log('Data artikel yang ditarik siap.');
} catch (err) {
  // Labelnya masih bisa berasal dari judul dan OpenAlex, jadi deploy tetap dilanjutkan.
  console.warn('Data artikel yang ditarik gagal diunduh:', err.message);
}

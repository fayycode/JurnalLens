/** Pengirim email berisi kode masuk. Aktif bila SMTP_URL diisi. */
import nodemailer from 'nodemailer';

const SMTP_URL = process.env.SMTP_URL || '';
const FROM = process.env.MAIL_FROM || (SMTP_URL && decodeURIComponent(new URL(SMTP_URL).username));
const transport = SMTP_URL ? nodemailer.createTransport(SMTP_URL, { from: `JurnalLens <${FROM}>` }) : null;

export const isMailOn = Boolean(transport);

const send = (to, subject, lines) => transport.sendMail({ to, subject, text: lines.join('\n\n') });

export const sendCode = (to, code, purpose, minutes) =>
  send(to, `${code} adalah kode JurnalLens Anda`, [
    purpose === 'register' ? 'Masukkan kode ini untuk menyelesaikan pendaftaran di JurnalLens:' : 'Masukkan kode ini untuk membuat kata sandi baru di JurnalLens:',
    code,
    `Kode berlaku ${minutes} menit. Jangan berikan kepada siapa pun. Kalau Anda tidak memintanya, abaikan email ini.`,
  ]);

export const sendAlreadyRegistered = (to) =>
  send(to, 'Anda sudah punya akun JurnalLens', [
    'Seseorang mencoba mendaftar di JurnalLens dengan email ini, tetapi akunnya sudah ada.',
    'Kalau itu Anda, silakan masuk seperti biasa, atau pakai "Lupa kata sandi". Kalau bukan, abaikan email ini.',
  ]);

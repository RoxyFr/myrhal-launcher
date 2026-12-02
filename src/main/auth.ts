import { safeStorage } from 'electron';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Auth } from 'msmc';
import { CONFIG } from './config';
import { dataDir } from './paths';

export interface Account {
  name: string;
  uuid: string;
  accessToken: string;
}

const file = () => path.join(dataDir(), 'compte.dat');

function newAuth(): Auth {
  const auth = new Auth('select_account');
  auth.token.client_id = CONFIG.microsoftClientId;
  return auth;
}

async function saveRefresh(token: string): Promise<void> {
  const data = safeStorage.isEncryptionAvailable()
    ? Buffer.concat([Buffer.from('E1'), safeStorage.encryptString(token)])
    : Buffer.concat([Buffer.from('P1'), Buffer.from(token)]);
  await fsp.mkdir(dataDir(), { recursive: true });
  await fsp.writeFile(file(), data, { mode: 0o600 });
}

async function loadRefresh(): Promise<string | null> {
  try {
    const data = await fsp.readFile(file());
    const tag = data.subarray(0, 2).toString();
    const body = data.subarray(2);
    if (tag === 'E1') return safeStorage.decryptString(body);
    if (tag === 'P1') return body.toString();
  } catch {
    /* pas de compte enregistré */
  }
  return null;
}

async function toAccount(xbox: Awaited<ReturnType<Auth['launch']>>): Promise<Account> {
  const mc = await xbox.getMinecraft();
  if (!mc.profile) throw new Error("Ce compte Microsoft ne possède pas Minecraft Java Edition.");
  await saveRefresh(xbox.save());
  return { name: mc.profile.name, uuid: mc.profile.id, accessToken: mc.mcToken };
}

/** Ouvre la fenêtre de connexion Microsoft. */
export async function login(): Promise<Account> {
  const xbox = await newAuth().launch('electron', {
    width: 520,
    height: 650,
    resizable: false,
    title: 'Connexion Microsoft',
  } as never);
  return toAccount(xbox);
}

/** Reconnexion silencieuse avec le compte enregistré. */
export async function restore(): Promise<Account | null> {
  const refresh = await loadRefresh();
  if (!refresh) return null;
  try {
    return await toAccount(await newAuth().refresh(refresh));
  } catch {
    return null;
  }
}

export async function logout(): Promise<void> {
  await fsp.rm(file(), { force: true });
}

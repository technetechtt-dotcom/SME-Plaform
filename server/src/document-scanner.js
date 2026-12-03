import { createHash } from 'node:crypto';
import net from 'node:net';

const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

const executableSignatures = [
  { name: 'Windows executable', test: buffer => buffer.length > 2 && buffer[0] === 0x4d && buffer[1] === 0x5a },
  { name: 'ELF executable', test: buffer => buffer.length > 4 && buffer.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46])) },
  { name: 'Mach-O executable', test: buffer => buffer.length > 4 && [0xfeedface, 0xcefaedfe, 0xfeedfacf, 0xcffaedfe].includes(buffer.readUInt32BE(0)) },
  { name: 'Shell script', test: buffer => buffer.subarray(0, 2).toString('utf8') === '#!' }
];

export function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

export function inspectBufferLocally(buffer) {
  const text = buffer.toString('utf8');
  if (text.includes(EICAR)) {
    return { status: 'infected', scanner: 'local-heuristics', reason: 'EICAR antivirus test signature detected', signatures: ['EICAR'] };
  }
  const executable = executableSignatures.find(signature => signature.test(buffer));
  if (executable) {
    return {
      status: 'quarantined',
      scanner: 'local-heuristics',
      reason: `${executable.name} content is not permitted in document storage`,
      signatures: [executable.name]
    };
  }
  if (buffer.includes(0) && buffer.length > 1024 && !buffer.subarray(0, 4).equals(Buffer.from('%PDF'))) {
    // Null bytes alone are common in Office files; only use this as context,
    // not a detection. Keep the result clean when no signature matched.
  }
  return { status: 'clean', scanner: 'local-heuristics', reason: 'No blocked signature detected', signatures: [] };
}

function scanWithClamAv(buffer) {
  const host = process.env.CLAMAV_HOST;
  const port = Number(process.env.CLAMAV_PORT || 3310);
  if (!host) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    const chunks = [];
    const timeout = setTimeout(() => {
      socket.destroy();
      reject(new Error('ClamAV scan timed out'));
    }, Number(process.env.CLAMAV_TIMEOUT_MS || 15000));
    socket.on('connect', () => {
      socket.write('zINSTREAM\0');
      const size = Buffer.alloc(4);
      size.writeUInt32BE(buffer.length);
      socket.write(size);
      socket.write(buffer);
      socket.write(Buffer.alloc(4));
    });
    socket.on('data', chunk => chunks.push(chunk));
    socket.on('error', error => {
      clearTimeout(timeout);
      reject(error);
    });
    socket.on('end', () => {
      clearTimeout(timeout);
      const response = Buffer.concat(chunks).toString('utf8').replace(/\0/g, '').trim();
      if (/:\s*OK$/i.test(response)) {
        resolve({ status: 'clean', scanner: 'clamav', reason: 'ClamAV reported no detection', signatures: [] });
      } else {
        const signature = response.replace(/^stream:\s*/i, '').replace(/\s+FOUND$/i, '').trim();
        resolve({
          status: 'infected',
          scanner: 'clamav',
          reason: signature || 'ClamAV reported a detection',
          signatures: signature ? [signature] : []
        });
      }
    });
  });
}

export async function scanDocument(buffer) {
  const local = inspectBufferLocally(buffer);
  if (local.status !== 'clean') return local;
  try {
    const clam = await scanWithClamAv(buffer);
    return clam || local;
  } catch (error) {
    if (process.env.CLAMAV_REQUIRED === 'true') {
      return {
        status: 'quarantined',
        scanner: 'clamav',
        reason: `Malware scanner unavailable: ${error.message}`,
        signatures: []
      };
    }
    return {
      ...local,
      scanner: 'local-heuristics',
      reason: 'No blocked signature detected; ClamAV unavailable and not required',
      clamavError: error.message
    };
  }
}

import { randomBytes,createHmac,createCipheriv,createDecipheriv,timingSafeEqual } from 'node:crypto';
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function encodeBase32(bytes){let bits=0,value=0,out='';for(const byte of bytes){value=(value<<8)|byte;bits+=8;while(bits>=5){out+=alphabet[(value>>>(bits-5))&31];bits-=5;}}if(bits)out+=alphabet[(value<<(5-bits))&31];return out;}
export function generateSecret(){return randomBytes(20);}
export function seal(bytes){const key=readKey(),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);return Buffer.concat([iv,cipher.update(bytes),cipher.final(),cipher.getAuthTag()]);}
export function open(bytes){const d=createDecipheriv('aes-256-gcm',readKey(),bytes.subarray(0,12));d.setAuthTag(bytes.subarray(-16));return Buffer.concat([d.update(bytes.subarray(12,-16)),d.final()]);}
function readKey(){const k=process.env.MFA_ENCRYPTION_KEY||'';if(!/^[a-f0-9]{64}$/i.test(k))throw Error('MFA encryption key not configured');return Buffer.from(k,'hex');}
export function configured(){return /^[a-f0-9]{64}$/i.test(process.env.MFA_ENCRYPTION_KEY||'');}
// MFA is currently switched off product-wide ("for now"): nothing requires,
// checks or offers it unless MFA_ENABLED=true is set explicitly. The enrolment
// machinery (sealed secrets, recovery codes, TOTP verification) stays in place
// so enforcement can be switched back on without a data migration.
export function enabled(){return process.env.MFA_ENABLED==='true';}
export function matchStep(secret,code,last=-1,now=Date.now()){if(!/^\d{6}$/.test(code||''))return null;const step=Math.floor(now/30000);for(const s of [step,step-1,step+1]){if(s<=Number(last)||s<0)continue;const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(s));const h=createHmac('sha1',secret).update(counter).digest(),offset=h[h.length-1]&15;const expected=String((h.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,'0');if(timingSafeEqual(Buffer.from(expected),Buffer.from(code)))return s;}return null;}

import { execSync } from 'node:child_process';
export default function () {
  execSync('bash dev-server/reset-db.sh', { stdio: 'inherit' });
}

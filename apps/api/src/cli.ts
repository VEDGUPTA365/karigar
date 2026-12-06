import { z } from 'zod';
import { password } from '@karigar/shared';
import { migrate,pool } from './common/db';
import { seed,seedAdmin,seedDemo } from './common/seed';

try {
  switch (process.argv[2]) {
    case 'migrate': await migrate(); break;
    case 'seed': await seed(); break;
    case 'seed-admin':
      await seed();
      await seedAdmin(z.email().parse(process.env.SEED_ADMIN_EMAIL),password.parse(process.env.SEED_ADMIN_PASSWORD));
      console.log('Administrator created.');
      break;
    case 'seed-demo': await seedDemo(); break;
    default: throw new Error('Usage: pnpm cli migrate | seed | seed-admin | seed-demo');
  }
} finally {
  await pool.end();
}

import 'dotenv/config';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const devDatabaseUrl = process.env.DATABASE_URL;

if (!testDatabaseUrl) {
  throw new Error('TEST_DATABASE_URL must be set to run tests');
}

if (testDatabaseUrl === devDatabaseUrl) {
  throw new Error(
    'Refusing to run tests: TEST_DATABASE_URL must not match DATABASE_URL'
  );
}

process.env.DATABASE_URL = testDatabaseUrl;

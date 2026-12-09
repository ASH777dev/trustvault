require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { Pool } = require("pg");

async function runMigrations() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is missing in .env");
  }

 const pool = new Pool({
  connectionString: databaseUrl,
  ...(databaseUrl.includes("sslmode=")
    ? {}
    : { ssl: databaseUrl.includes("localhost") ? false : { rejectUnauthorized: true } }),
});

  try {
    const sqlPath = path.join(__dirname, "..", "..", "migrations", "001_init.sql");
    const sql = fs.readFileSync(sqlPath, "utf8");
    await pool.query(sql);

    const res = await pool.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
      ORDER BY table_name;
    `);
    const tables = res.rows.map((r) => r.table_name).join(", ");
    console.log("Migration 001_init.sql applied successfully.");
    console.log(`Verified tables: ${tables}`);
  } finally {
    await pool.end();
  }
}

runMigrations().catch((err) => {
  console.error("Migration failed:", err.message);
  process.exit(1);
});
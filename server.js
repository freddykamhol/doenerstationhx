process.env.NODE_ENV = 'production';
process.chdir(__dirname);

async function start() {
  const hostname = process.env.HOST || '0.0.0.0';
  const port = Number(process.env.PORT ?? '3000');
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT muss zwischen 1 und 65535 liegen.');
  }

  const { createServer } = await import('node:http');
  const { default: next } = await import('next');
  const app = next({ dev: false, hostname, port, dir: __dirname });
  const handle = app.getRequestHandler();

  await app.prepare();
  const server = createServer((request, response) => {
    void handle(request, response).catch(() => {
      if (response.headersSent) {
        response.destroy();
        return;
      }
      response.statusCode = 500;
      response.end('Interner Serverfehler.');
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, hostname, () => {
      server.removeListener('error', reject);
      resolve();
    });
  });
  console.log(`Döner Station läuft auf Port ${port}.`);
}

start().catch((error) => {
  console.error('Döner Station konnte nicht gestartet werden:', error.message);
  process.exitCode = 1;
});

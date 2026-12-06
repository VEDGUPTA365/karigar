import createNextIntlPlugin from 'next-intl/plugin';

const api = process.env.API_ORIGIN ?? 'http://localhost:4000';

export default createNextIntlPlugin('./src/i18n/request.ts')({
  ...(process.env.KARIGAR_NEXT_DIST ? { distDir: process.env.KARIGAR_NEXT_DIST } : {}),
  devIndicators: false,
  logging: { incomingRequests: { ignore: [/^\/m\//, /^\/account\/(verify|reset)/, /^\/api\/v1\/m\//] } },
  transpilePackages: ['@karigar/shared', '@karigar/ui'],
  async rewrites() {
    return [{ source: '/api/v1/:path*', destination: api + '/api/v1/:path*' }];
  },
  async headers() {
    const privateHeaders = [{ key: 'Referrer-Policy', value: 'no-referrer' }, { key: 'Cache-Control', value: 'private, no-store' }];
    return [{ source: '/m/:path*', headers: privateHeaders }, { source: '/account/:path*', headers: privateHeaders },
      { source: '/studio/:path*', headers: privateHeaders }];
  }
});

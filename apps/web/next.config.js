/* eslint-env node */
/* eslint-disable no-undef */
/* eslint-disable turbo/no-undeclared-env-vars */
/** @type {import('next').NextConfig} */
const backendUrl = (
  process.env.INTERNAL_API_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'https://linkfork.onrender.com'
).replace(/\/+$/, '');

const nextConfig = {
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination: `${backendUrl}/:path*`,
      },
    ];
  },
};

export default nextConfig;

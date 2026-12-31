/**
 * Identifies the running deployment. Vercel sets VERCEL_DEPLOYMENT_ID at build and run time;
 * locally it falls back to the process start, which only changes when the dev server restarts.
 */
export const APP_VERSION: string = process.env.VERCEL_DEPLOYMENT_ID ?? `dev-${process.pid}`;

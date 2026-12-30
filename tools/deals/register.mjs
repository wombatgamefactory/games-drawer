// Lets Node run the game engines as they are: their imports leave off the ".ts". Use with
// `node --import ./tools/deals/register.mjs tools/deals/make.ts`.
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && !/\.(ts|mjs|js|json|css|svg)$/.test(specifier)) {
      try {
        return next(`${specifier}.ts`, context);
      } catch {
        // Not a TypeScript file after all.
      }
    }
    return next(specifier, context);
  },
});

// A script that is not built yet must fail, so nobody mistakes it for a passing check.
const [script, requirement] = process.argv.slice(2);
console.error(`Not built yet: npm run ${script} (${requirement})`);
process.exit(1);

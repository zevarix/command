import { runControllers } from '../src/controllers/run';

const seeds = process.argv.slice(2);
if (seeds.some((s) => !/^(0|[1-9][0-9]{0,9})$/.test(s))) {
  console.error('Usage: node --import tsx scripts/controllers.ts [seed ...]');
  process.exitCode = 1;
} else {
  try {
    const report = await runControllers({ seeds: seeds.length ? seeds.map(Number) : [25] });
    console.log(JSON.stringify(report));
    if (report.stopped || report.excludedSeeds.length) process.exitCode = 1;
  } catch {
    // Never echo supplied arguments, transport exceptions or adapter details.
    console.error(
      'Comparison failed. Check the local listener and supply 1–32 distinct unsigned 32-bit seeds.',
    );
    process.exitCode = 1;
  }
}

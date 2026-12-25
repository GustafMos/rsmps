import { it } from 'vitest';
import { budget } from '../test-budget';
import { auditPipelines, PARTS } from './pipeline-audit';

it(`no node compiles a new shader because a number parameter changed (part 2 of ${PARTS})`, () => auditPipelines(1), budget(600_000)); // CI is slower than a developer machine

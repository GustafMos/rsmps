/**
 * Own Loop: the internal node the flattening puts behind each output of a Loop Group (group.ts). It does what the Repeat node does, for a
 * socket of any type (`type` picks it). Hidden: it is never added by hand and never saved.
 */
import { defineNode } from '../../define';
import { LOOP_TYPES, OWN_LOOP_PARAMS, loopPull, loopSummary } from '../../lib/own-loop';

export default defineNode({
  id: 'own-loop',
  hidden: true,
  limitable: false,
  title: 'Own Loop',
  category: 'time',
  description: 'Inside a Loop Group: runs what is wired into it on the group\'s own loop.',
  inputs: { value: { type: 'number', lazy: true, label: 'Value' } },
  outputs: { value: { type: 'number', label: 'Value' } },
  params: {
    type: { type: 'enum', default: 'number', options: LOOP_TYPES.map((value) => ({ value, label: value })), label: 'Type' },
    ...OWN_LOOP_PARAMS,
  },
  retypeBy: 'type',
  summary: (p) => loopSummary(p),
  guide: {
    does: 'Inside a Loop Group: runs what is wired into it on the group\'s own loop.',
    steps: ['Select some nodes and choose Loop Group.', 'Set Loop length and Speed on the group.'],
  },
  async render(ctx) {
    return { value: await ctx.pull('value', loopPull(ctx.time.seconds, ctx.params, ctx.time.fps)) };
  },
});

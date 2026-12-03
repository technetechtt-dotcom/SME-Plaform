import test from 'node:test';import assert from 'node:assert/strict';import {riskSignals} from '../src/regional-logic.js';
test('no prediction without evidence',()=>assert.equal(riskSignals([]).level,'insufficient_data'));
test('reviewed negative trends produce transparent flags',()=>assert.equal(riskSignals([{revenue_cents:50,expenses_cents:60,employees:1},{revenue_cents:100,expenses_cents:30,employees:2}]).level,'priority_review'));

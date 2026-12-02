import test from 'node:test';
import assert from 'node:assert/strict';
import { AGENT_CAPABILITY_REGISTRY } from './agentCapabilityRegistry';
import {
  getTabCommandSummary,
  getTabVoiceGuide,
  getVoiceCommandsForTab,
  isRolePermittedForCommand,
  VOICE_COMMAND_CATALOG,
  VOICE_REFERENCE_TABS,
  type VoiceReferenceTabId,
} from './voiceCommandReference';

test('Every navigation tab has an onboarding guide and at least 3 supported voice commands', () => {
  const expectedTabs: VoiceReferenceTabId[] = [
    'voice',
    'patients',
    'lab',
    'approvals',
    'agents',
    'config',
  ];

  assert.equal(VOICE_REFERENCE_TABS.length, expectedTabs.length);
  for (const tab of expectedTabs) {
    const guide = getTabVoiceGuide(tab);
    assert.equal(guide.tabId, tab);
    assert.ok(guide.onboardingSummary.length > 20);
    assert.ok(guide.workflowTip.length > 15);

    const commands = getVoiceCommandsForTab({ tab });
    assert.ok(
      commands.length >= 3,
      `Expected at least 3 voice commands for tab "${tab}", got ${commands.length}`
    );
  }
});

test('All voice reference commands map to valid registered capabilities and include all 4 languages', () => {
  const validCapabilities = new Set(AGENT_CAPABILITY_REGISTRY.map((c) => c.id));
  const requiredLanguages = ['english', 'hinglish', 'hindi', 'kannada'] as const;

  for (const cmd of VOICE_COMMAND_CATALOG) {
    assert.ok(
      validCapabilities.has(cmd.capabilityId),
      `Command "${cmd.id}" references unknown capability "${cmd.capabilityId}"`
    );
    assert.ok(cmd.tabIds.includes(cmd.primaryTab), `Primary tab must be in tabIds for ${cmd.id}`);
    for (const lang of requiredLanguages) {
      assert.ok(
        cmd.examples[lang] && cmd.examples[lang].trim().length > 6,
        `Command "${cmd.id}" missing non-empty "${lang}" example`
      );
    }
  }
});

test('Tab filtering prioritizes primary-tab commands and supports cross-language search', () => {
  const labCommands = getVoiceCommandsForTab({ tab: 'lab' });
  assert.equal(labCommands[0].primaryTab, 'lab');

  const hindiSearch = getVoiceCommandsForTab({
    tab: 'voice',
    includeAllTabs: true,
    searchQuery: 'दीपा मूर्ति',
  });
  assert.ok(hindiSearch.length >= 2);

  const rescheduleOnly = getVoiceCommandsForTab({
    tab: 'patients',
    searchQuery: 'reschedule',
  });
  assert.equal(rescheduleOnly.length, 1);
  assert.equal(rescheduleOnly[0].id, 'cmd-reschedule-notify');
});

test('RBAC role filtering accurately distinguishes RECEPTIONIST vs LAB_TECHNICIAN permissions', () => {
  const specimenCmd = VOICE_COMMAND_CATALOG.find((c) => c.id === 'cmd-update-specimen');
  assert.ok(specimenCmd);
  assert.equal(isRolePermittedForCommand(specimenCmd, 'RECEPTIONIST'), false);
  assert.equal(isRolePermittedForCommand(specimenCmd, 'LAB_TECHNICIAN'), true);
  assert.equal(isRolePermittedForCommand(specimenCmd, 'DOCTOR'), false);

  const labSummaryReceptionist = getTabCommandSummary('lab', 'RECEPTIONIST');
  const labSummaryLabTech = getTabCommandSummary('lab', 'LAB_TECHNICIAN');
  assert.ok(labSummaryReceptionist.totalForTab > labSummaryReceptionist.permittedForRole);
  assert.ok(labSummaryLabTech.permittedForRole >= 3);
});

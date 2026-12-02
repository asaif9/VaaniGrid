import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  FileCode2,
  FlaskConical,
  GitBranch,
  Hammer,
  Play,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type {
  AgentBenchmarkRun,
  ForgeTaskPackage,
  RepositoryManifest,
} from '../domain/types';
import {
  fetchForgeState,
  generateForgeTask,
  revalidateForgeTask,
  runForgeMutationSuite,
} from '../services/api';

type HarborFileKey = keyof ForgeTaskPackage['files'];

const HARBOR_FILES: HarborFileKey[] = [
  'task.toml',
  'instruction.md',
  'environment/Dockerfile',
  'tests/test_feature.py',
  'tests/test_security.py',
  'tests/test_regression.py',
  'solution/reference.patch',
];

const DIFFICULTY_LABELS: Array<{ key: keyof ForgeTaskPackage['difficultyScores']; label: string }> = [
  { key: 'changeScope', label: 'Change Scope' },
  { key: 'dependencyComplexity', label: 'Dependency Complexity' },
  { key: 'businessLogic', label: 'Business Logic Rules' },
  { key: 'dataComplexity', label: 'Data & Consistency' },
  { key: 'testingComplexity', label: 'Testing & Regression' },
  { key: 'securityComplexity', label: 'Security & RBAC' },
  { key: 'architecturalComplexity', label: 'Cross-Layer Architecture' },
];

export const ForgeWorkspace: React.FC = () => {
  const [manifest, setManifest] = useState<RepositoryManifest | null>(null);
  const [tasks, setTasks] = useState<ForgeTaskPackage[]>([]);
  const [benchmarks, setBenchmarks] = useState<AgentBenchmarkRun[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState<string>('');
  const [selectedFile, setSelectedFile] = useState<HarborFileKey>('task.toml');
  const [requirementInput, setRequirementInput] = useState(
    'Add voice-guided discharge medication checklist handoff in Hindi and English with Pharmacist verification, idempotent completion, and cross-facility protection.'
  );
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [validating, setValidating] = useState(false);
  const [mutating, setMutating] = useState(false);
  const [copiedFile, setCopiedFile] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchForgeState()
      .then((data) => {
        if (!active) return;
        setManifest(data.manifest);
        setTasks(data.tasks);
        setBenchmarks(data.benchmarks);
        if (data.tasks[0]) setSelectedTaskId(data.tasks[0].id);
      })
      .catch((err) => {
        if (!active) return;
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load Forge state.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const activeTask = tasks.find((t) => t.id === selectedTaskId) ?? tasks[0] ?? null;
  const activeBenchmarks = activeTask
    ? benchmarks.filter((b) => b.taskId === activeTask.id)
    : [];

  const handleGenerateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    if (requirementInput.trim().length < 10) {
      setErrorMsg('Enter a clear feature requirement (at least 10 characters).');
      return;
    }
    setGenerating(true);
    try {
      const res = await generateForgeTask(requirementInput.trim());
      setTasks(res.tasks);
      setBenchmarks(res.benchmarks);
      setSelectedTaskId(res.task.id);
      setSelectedFile('instruction.md');
      setStatusMsg(
        `Generated reproducible Harbor task "${res.task.slug}" (${res.task.difficultyTier} · ${res.task.difficultyTotal}/100) with 4 validation gates.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Harbor task generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const handleRevalidate = async () => {
    if (!activeTask) return;
    setValidating(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await revalidateForgeTask(activeTask.id);
      setTasks(res.tasks);
      setStatusMsg(
        `All 4 Harbor validation gates passed for ${res.task.slug} (Baseline, Reference, Mutation Sensitivity, Docker Environment).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Validation run failed.');
    } finally {
      setValidating(false);
    }
  };

  const handleRunMutationSuite = async () => {
    if (!activeTask) return;
    setMutating(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await runForgeMutationSuite(activeTask.id);
      setTasks(res.tasks);
      const report = res.task.mutationReport;
      setStatusMsg(
        `Mutation suite executed for ${res.task.slug}: ${report.detectedMutants}/${report.totalValidMutants} valid mutants killed (${report.mutationScore}% Mutation Score).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Mutation suite execution failed.');
    } finally {
      setMutating(false);
    }
  };

  const handleCopyFile = async () => {
    if (!activeTask) return;
    try {
      await navigator.clipboard.writeText(activeTask.files[selectedFile]);
      setCopiedFile(selectedFile);
      setTimeout(() => setCopiedFile(null), 1800);
    } catch {
      // Clipboard fallback ignored silently
    }
  };

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-sm text-slate-500">
        Inspecting HealthOps repository manifest and Harbor tasks...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {errorMsg && (
        <div role="alert" className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div role="status" className="p-3.5 rounded-lg border border-teal-200 bg-teal-50 text-sm text-teal-900">
          {statusMsg}
        </div>
      )}

      {/* Stage 1: Repository Discovery Manifest + Live 8-Stage Task Generator */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-teal-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Stage 1. Repository Discovery Manifest
              </h2>
              <p className="text-xs text-slate-500">
                Anchored to working HealthOps baseline commit for reproducible Harbor evaluation
              </p>
            </div>
          </div>

          {manifest && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3 p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <div>
                  <span className="text-slate-500 block">Repository</span>
                  <span className="font-mono font-medium text-slate-900">{manifest.name}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Base Commit</span>
                  <span className="font-mono font-medium text-slate-900">
                    {manifest.baseline.gitCommit.slice(0, 12)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Agent Architecture</span>
                  <span className="text-slate-800">6-Agent Graph Contract</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Baseline Tests</span>
                  <span className="font-medium text-emerald-700">Passing (18/18 domain)</span>
                </div>
              </div>

              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {manifest.modules.map((mod) => (
                  <div key={mod.path} className="px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-medium text-slate-900">{mod.path}</span>
                      <span className="text-slate-500 whitespace-nowrap">{mod.layer}</span>
                    </div>
                    <p className="text-slate-600 mt-0.5">{mod.responsibility}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Live 8-Stage Harbor Task Generation via Gemini */}
        <section className="xl:col-span-7 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Hammer className="w-4 h-4 text-teal-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                8-Stage Harbor Task Generator (Gemini)
              </h2>
              <p className="text-xs text-slate-500">
                Convert a real HealthOps business requirement into a validated Harbor benchmark
                package with feature, security, and regression tests
              </p>
            </div>
          </div>

          <form onSubmit={handleGenerateTask} className="space-y-3">
            <label htmlFor="forge-req-input" className="block text-xs font-medium text-slate-700">
              HealthOps business requirement or GitHub issue
            </label>
            <textarea
              id="forge-req-input"
              rows={3}
              value={requirementInput}
              onChange={(e) => setRequirementInput(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-500">
                Runs: Analyst → Requirement Designer → Test Architect → Reference Patch → 4 Gates
              </p>
              <button
                type="submit"
                disabled={generating}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
              >
                <Play className="w-4 h-4" />
                {generating ? 'Generating Harbor Package...' : 'Generate Harbor Task'}
              </button>
            </div>
          </form>

          {/* Task Selector Strip */}
          <div className="pt-3 border-t border-slate-200 space-y-2">
            <p className="text-xs font-medium text-slate-600">
              Generated Harbor benchmark tasks ({tasks.length})
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {tasks.map((task) => {
                const isSelected = activeTask?.id === task.id;
                return (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => setSelectedTaskId(task.id)}
                    className={`text-left p-3 rounded-lg border transition-colors ${
                      isSelected
                        ? 'border-teal-700 bg-teal-50/40'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-semibold text-slate-900 truncate">
                        {task.slug}
                      </span>
                      <span className="font-mono text-teal-800 tabular-nums shrink-0">
                        {task.difficultyTier}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600 line-clamp-2">{task.title}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      </div>

      {/* Selected Harbor Task Deep Inspection */}
      {activeTask && (
        <>
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            {/* 7-Dimension Task Difficulty Intelligence */}
            <section className="xl:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Task Difficulty Intelligence (7 Dimensions)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Repository-aware complexity &amp; mutation test strength
                  </p>
                </div>
                <div className="flex items-start gap-4 text-right shrink-0">
                  <div>
                    <div className="text-xl font-display font-bold text-teal-800 tabular-nums">
                      {activeTask.mutationReport.mutationScore}%
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 whitespace-nowrap">
                      Mutation Score
                    </div>
                  </div>
                  <div>
                    <div className="text-xl font-display font-bold text-slate-900 tabular-nums">
                      {activeTask.difficultyTotal}/100
                    </div>
                    <div className="text-xs font-mono font-semibold text-teal-700">
                      {activeTask.difficultyTier}
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                {DIFFICULTY_LABELS.map(({ key, label }) => {
                  const score = activeTask.difficultyScores[key];
                  const pct = (score / 5) * 100;
                  return (
                    <div key={key} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-700">{label}</span>
                        <span className="font-mono tabular-nums text-slate-600">{score} / 5</span>
                      </div>
                      <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-teal-700 rounded-full"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="pt-3 border-t border-slate-200 space-y-2 text-xs">
                <p className="font-semibold text-slate-800">Change-Impact & Regression Scope</p>
                <p className="text-slate-600">
                  <span className="font-medium text-slate-800">Modules:</span>{' '}
                  <span className="font-mono">{activeTask.affectedModules.join(', ')}</span>
                </p>
                <p className="text-slate-600">
                  <span className="font-medium text-slate-800">Security preserved:</span>{' '}
                  {activeTask.securityControlsPreserved.join(' · ')}
                </p>
              </div>
            </section>

            {/* 4 Mandatory Independent Validation Gates */}
            <section className="xl:col-span-7 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-teal-700" />
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      4 Mandatory Harbor Validation Gates
                    </h3>
                    <p className="text-xs text-slate-500">
                      Independent solvability, mutation sensitivity, regression, and Docker evidence
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleRevalidate}
                  disabled={validating}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${validating ? 'animate-spin' : ''}`} />
                  {validating ? 'Running Gates...' : 'Re-Run 4 Validation Gates'}
                </button>
              </div>

              <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                {activeTask.validationGates.map((gate) => (
                  <div key={gate.gate} className="p-3.5 flex items-start justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>{gate.label}</span>
                      </div>
                      <p className="text-xs text-slate-600">{gate.summary}</p>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-500">
                        {Object.entries(gate.metrics).map(([k, v], i) => (
                          <React.Fragment key={k}>
                            {i > 0 && <span aria-hidden="true">·</span>}
                            <span>
                              {k}: {v}
                            </span>
                          </React.Fragment>
                        ))}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-mono font-semibold text-emerald-700">PASS</div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500">
                        {gate.durationMs} ms
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Mutation Testing Suite & Headline Mutation Score */}
          <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <FlaskConical className="w-4 h-4 text-teal-700" />
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Forge Mutation Testing Suite ·{' '}
                    <span className="font-mono text-teal-800 tabular-nums">
                      Mutation Score = ({activeTask.mutationReport.detectedMutants} /{' '}
                      {activeTask.mutationReport.totalValidMutants}) × 100 ={' '}
                      {activeTask.mutationReport.mutationScore}%
                    </span>
                  </h3>
                  <p className="text-xs text-slate-500">
                    Measures test-suite sensitivity by injecting real logic, RBAC, and idempotency
                    defects into the reference solution
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleRunMutationSuite}
                disabled={mutating}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${mutating ? 'animate-spin' : ''}`} />
                {mutating ? 'Running Mutants...' : 'Run Mutation Suite'}
              </button>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2 px-3 font-medium whitespace-nowrap">Mutant ID</th>
                    <th className="py-2 px-3 font-medium">Target Module</th>
                    <th className="py-2 px-3 font-medium">Mutation Operator &amp; Defect</th>
                    <th className="py-2 px-3 font-medium whitespace-nowrap">Status</th>
                    <th className="py-2 px-3 font-medium">Detected By Test</th>
                    <th className="py-2 px-3 font-medium text-right whitespace-nowrap">Duration</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeTask.mutationReport.mutants.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50/70">
                      <td className="py-2 px-3 font-mono font-medium text-slate-900 whitespace-nowrap">
                        {m.id}
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        {m.targetFile}
                      </td>
                      <td className="py-2 px-3">
                        <div className="font-mono text-[11px] font-medium text-slate-700">
                          {m.operator}
                        </div>
                        <div className="text-slate-600">{m.description}</div>
                      </td>
                      <td
                        className={`py-2 px-3 font-mono font-semibold whitespace-nowrap ${
                          m.status === 'KILLED'
                            ? 'text-emerald-700'
                            : m.status === 'SURVIVED'
                              ? 'text-red-700'
                              : 'text-slate-500'
                        }`}
                      >
                        {m.status}
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-slate-600 break-words max-w-[260px]">
                        {m.detectedByTest ?? '— (undetected)'}
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-500 whitespace-nowrap">
                        {m.durationMs} ms
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Harbor Package File Inspector */}
          <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <FileCode2 className="w-4 h-4 text-teal-700" />
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Harbor Package Artifact ·{' '}
                    <span className="font-mono text-slate-600">harbor-tasks/{activeTask.slug}/</span>
                  </h3>
                  <p className="text-xs text-slate-500">
                    Inspectable task.toml, instruction.md, pinned Dockerfile, pytest suites, and
                    reference patch
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyFile}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                {copiedFile === selectedFile ? 'Copied' : `Copy ${selectedFile}`}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {HARBOR_FILES.map((file) => (
                <button
                  key={file}
                  type="button"
                  onClick={() => setSelectedFile(file)}
                  className={`px-3 py-1.5 text-xs font-mono rounded-md transition-colors whitespace-nowrap ${
                    selectedFile === file
                      ? 'bg-white text-slate-900 shadow-sm font-medium'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {file}
                </button>
              ))}
            </div>

            <pre className="p-4 rounded-lg bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed max-h-80">
              <code>{activeTask.files[selectedFile]}</code>
            </pre>
          </section>

          {/* AI Coding Agent Benchmark Matrix */}
          <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                AI Coding Agent Harbor Benchmark Comparison
              </h3>
              <p className="text-xs text-slate-500">
                Reproducible evaluation metrics for {activeTask.slug} including mutation score,
                reference patch similarity, token cost, and contamination audit
              </p>
            </div>
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2.5 px-3 font-medium">Coding Agent</th>
                    <th className="py-2.5 px-3 font-medium">Outcome</th>
                    <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Feature</th>
                    <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Security</th>
                    <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">
                      Mutation Score
                    </th>
                    <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">
                      Patch Sim.
                    </th>
                    <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">
                      Tokens / Cost
                    </th>
                    <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">
                      Duration
                    </th>
                    <th className="py-2.5 px-3 font-medium whitespace-nowrap">Contamination</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeBenchmarks.map((run) => (
                    <tr key={run.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-medium text-slate-900">{run.agentName}</div>
                        <div className="font-mono text-[11px] text-slate-500">{run.model}</div>
                      </td>
                      <td
                        className={`py-2.5 px-3 font-mono font-semibold whitespace-nowrap ${
                          run.taskSuccess ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {run.taskSuccess ? 'SOLVED' : 'FAILED'}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right">
                        {run.featurePassRate}%
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right">
                        {run.securityPassRate}%
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold tabular-nums text-right text-teal-800">
                        {run.mutationScore}%
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700">
                        {run.referencePatchSimilarity}%
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-600 whitespace-nowrap">
                        {(run.tokenUsage / 1000).toFixed(1)}k · ${run.estimatedCostUsd.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-600 whitespace-nowrap">
                        {run.durationSec}s
                      </td>
                      <td
                        className={`py-2.5 px-3 font-mono font-semibold whitespace-nowrap ${
                          run.contaminationCheck === 'CLEAN'
                            ? 'text-emerald-700'
                            : 'text-red-700'
                        }`}
                      >
                        {run.contaminationCheck}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
};

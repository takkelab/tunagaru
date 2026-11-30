// 調査ジョブのキュー（SQLite の job テーブルを使った、プロセス内のキュー）。
// 試作品では、ジョブを1つずつ順に実行する（並行させない。docs/spec/data.md#試作品での扱いステップ5）
import { AppError, notFound } from "../errors.ts";
import type { JobRecord } from "../ports/jobs.ts";
import { type InvestigationDeps, type JobSummary, runInvestigationJob } from "./investigate.ts";
import type { JobStage } from "./job-result.ts";
import { type InvestigationSource, toJobSource } from "./sources.ts";

export type SubmitInput = { entityId: string; sources: readonly InvestigationSource[] };

export class InvestigationQueue {
  readonly #deps: InvestigationDeps;
  #draining: Promise<JobSummary[]> | null = null;
  readonly #results = new Map<string, JobSummary>();
  readonly #stages = new Map<string, JobStage>();

  constructor(deps: InvestigationDeps) {
    this.#deps = deps;
  }

  /** ジョブを queued で作る。見積もりは実行を始めるときに出し直す */
  submit(input: SubmitInput, estimateUsd = 0): JobRecord {
    const deps = this.#deps;
    if (!deps.repo.getEntity(input.entityId)) throw notFound(`主体 ${input.entityId} がありません`);
    if (input.sources.length === 0) throw new AppError("validation", "出典がありません");
    const now = deps.clock.now().toISOString();
    const job: JobRecord = {
      id: deps.ids.newId("job"),
      entityId: input.entityId,
      sourcesJson: JSON.stringify(input.sources.map((s) => toJobSource(deps, s))),
      state: "queued",
      estimateUsd,
      error: null,
      resultJson: null,
      createdAt: now,
      updatedAt: now,
    };
    deps.repo.insertJob(job);
    return job;
  }

  /**
   * queued のジョブを、古い順に1つずつ実行する。実行中に呼ばれたら、同じ実行を待つ。
   * 返すのは、この呼び出しで実行したジョブの結果
   */
  drain(): Promise<JobSummary[]> {
    if (this.#draining) return this.#draining;
    const run = async (): Promise<JobSummary[]> => {
      const done: JobSummary[] = [];
      for (let job = this.#deps.repo.nextQueuedJob(); job; job = this.#deps.repo.nextQueuedJob()) {
        const id = job.id;
        const summary = await runInvestigationJob(this.#deps, id, (stage) =>
          this.#stages.set(id, stage),
        ).finally(() => this.#stages.delete(id));
        this.#results.set(id, summary);
        done.push(summary);
      }
      return done;
    };
    this.#draining = run().finally(() => {
      this.#draining = null;
    });
    return this.#draining;
  }

  /** 実行中のジョブの段階。実行中でなければ null */
  stage(jobId: string): JobStage | null {
    return this.#stages.get(jobId) ?? null;
  }

  /** このプロセスで実行したジョブの結果 */
  result(jobId: string): JobSummary | null {
    return this.#results.get(jobId) ?? null;
  }

  /** 前のプロセスが running のまま終わったジョブを failed にする（起動時に呼ぶ）。数を返す */
  recoverInterrupted(): number {
    const deps = this.#deps;
    const stuck = deps.repo.listJobsByState("running");
    for (const job of stuck) {
      deps.repo.updateJob(job.id, {
        state: "failed",
        error: "実行中にプロセスが終了しました。もう一度調査してください",
        updatedAt: deps.clock.now().toISOString(),
      });
    }
    return stuck.length;
  }
}

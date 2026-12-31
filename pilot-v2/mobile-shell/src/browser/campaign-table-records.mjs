import {factLogRecord} from './campaign-fact-log.mjs';
import {chronicleLogRecord} from './campaign-chronicle-log.mjs';
import {serviceRecord} from './campaign-work.mjs';

/** Keep the table's public and personal reading panels away from unresolved decisions. */
export function tableRecords(sheet,env,combat) {
  const view = env.client.view;
  if (view.activity || view.pending || combat) return;
  serviceRecord(sheet,env);
  chronicleLogRecord(sheet,env);
  factLogRecord(sheet,env);
}

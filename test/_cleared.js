/* 既存の機能テストの先頭で import する。モジュールを読んだ時点で台帳を全許諾の写しに差し替える */
import { useRegistryForTesting } from '../netlify/lib/rights.js';
import { clearedRegistry } from './helpers.js';

useRegistryForTesting(clearedRegistry());

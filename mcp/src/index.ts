import './config.js'; // Load and validate env vars first — will exit if invalid
import express, { Request, Response, NextFunction } from 'express';
import { createHash, timingSafeEqual } from 'crypto';
import { rateLimit } from 'express-rate-limit';
import { mcpAuthRouter, getOAuthProtectedResourceMetadataUrl } from '@modelcontextprotocol/sdk/server/auth/router.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { config } from './config.js';
import { registerTransactionTools } from './tools/transactions.js';
import { registerStockTools } from './tools/stocks.js';
import { registerBankAccountTools } from './tools/bankAccounts.js';
import { registerBankRecordTools } from './tools/bankRecords.js';
import { registerProfileTools } from './tools/profile.js';
import { registerCategoryTools } from './tools/categories.js';
import { registerTaskTools } from './tools/tasks.js';
import { registerReminderTools } from './tools/reminders.js';
import { registerNutritionTools } from './tools/nutrition.js';
import { registerHealthProfileTools } from './tools/healthProfile.js';
import { registerBodyScanTools } from './tools/bodyScans.js';
import { registerLabReportTools } from './tools/labReports.js';
import { registerWorkoutTools } from './tools/workouts.js';
import { registerDailyMetricsTools } from './tools/dailyMetrics.js';
import { registerSupplementPlanTools } from './tools/supplementPlan.js';
import { registerHealthOverviewTools, HEALTH_INSTRUCTIONS } from './tools/healthOverview.js';
import { registerEnergyTools } from './tools/energy.js';
import { registerTravelTools } from './tools/travel.js';
import { registerLifeDashboardTools } from './tools/lifeDashboard.js';
import { registerContentTemplateTools } from './tools/contentTemplates.js';
import { registerTrainingTools } from './tools/training.js';
import { registerExerciseLibraryTools } from './tools/exerciseLibrary.js';
import { registerCoachModeTools, seedCoachModes } from './tools/coachModes.js';
import { registerInvestmentPlanTools } from './tools/investmentPlan.js';
import { startInvestmentScheduler } from './pullbackChecker.js';
import { createDbApi } from './dbApi.js';
import { startHolidaySync } from './holidaySync.js';
import { startPriceHistoryJob } from './priceHistory.js';
import { accountsDb, loadUserContext, multiUserOn, ownerContext } from './accounts.js';
import { createAccountApi } from './accountApi.js';
import { cleanUpOAuth, oauthProvider, resourceUrl, SCOPE } from './oauth.js';
import { runAs, type UserContext } from './userContext.js';

// Set up Express HTTP server with StreamableHTTP transport
const app = express();
app.disable('x-powered-by');
// Behind nginx on this host: take the caller's address from the one proxy in front of us (used by the rate limits)
app.set('trust proxy', 1);
// Web app data API — mounted before the global JSON parser so it can use its own body limit
app.use('/api/db', createDbApi());
if (multiUserOn) {
  app.use('/api/account', createAccountApi());
  app.use(mcpAuthRouter({
    provider: oauthProvider,
    issuerUrl: new URL(config.PUBLIC_URL),
    resourceServerUrl: resourceUrl,
    scopesSupported: [SCOPE],
    resourceName: 'myAI-Life',
    clientRegistrationOptions: { clientSecretExpirySeconds: 0, rateLimit: { windowMs: 3600_000, limit: 60 } },
    // AI companies call these from a few shared addresses, so the per-address limits are generous
    tokenOptions: { rateLimit: { windowMs: 15 * 60_000, limit: 600 } },
    authorizationOptions: { rateLimit: { windowMs: 15 * 60_000, limit: 60 } },
  }));
}

interface McpRequest extends Request { user?: UserContext }

const digest = (v: string) => createHash('sha256').update(v).digest();
const ownerKeyDigest = digest(config.MCP_API_KEY);

// Who is calling /mcp? The owner's fixed key, or an access token a member approved. Nothing else gets through.
async function requireMcpUser(req: McpRequest, res: Response, next: NextFunction): Promise<void> {
  const header = req.get('Authorization') ?? '';
  const token = /^Bearer (\S+)$/i.exec(header)?.[1];
  try {
    if (token && timingSafeEqual(digest(token), ownerKeyDigest)) {
      req.user = ownerContext();
    } else if (token && multiUserOn) {
      const info = await oauthProvider.verifyAccessToken(token).catch(e => {
        if ((e as { errorCode?: string }).errorCode === 'invalid_token') return null;
        throw e;
      });
      req.user = info ? await loadUserContext(String(info.extra?.uid)) ?? undefined : undefined;
    }
  } catch (e) {
    console.error('[mcp] sign-in check failed:', (e as Error).message);
    res.status(503).json({ error: 'temporarily_unavailable' });
    return;
  }
  if (!req.user) {
    if (multiUserOn) {
      res.set('WWW-Authenticate', `Bearer ${token ? 'error="invalid_token", ' : ''}resource_metadata="${getOAuthProtectedResourceMetadataUrl(resourceUrl)}"`);
    }
    res.status(401).json({ error: 'Unauthorized', message: 'Valid Bearer token required' });
    return;
  }
  next();
}

// One tool call is about four requests
const mcpLimiter = rateLimit({
  windowMs: 60_000, limit: 600, standardHeaders: true, legacyHeaders: false,
  keyGenerator: req => (req as McpRequest).user!.uid,
  message: { error: 'too_many_requests', message: 'Too many requests, try again in a minute' },
});

// Health check endpoint — use this to verify the server is running
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', server: 'myai-life-mcp', version: '1.2.0' });
});

// MCP protocol endpoint. The sign-in is checked before the body is read; everything after runs as that one user.
app.all('/mcp', requireMcpUser, mcpLimiter, express.json({ limit: '4mb' }), async (req: McpRequest, res) => {
  const user = req.user!;
  // Create a fresh McpServer instance per request — stateless StreamableHTTP
  // mode requires a new instance for each connection to avoid the
  // "Already connected to a transport" error.
  const server = new McpServer(
    { name: 'myai-life-mcp', version: '1.2.0' },
    { instructions: HEALTH_INSTRUCTIONS },
  );
  registerTransactionTools(server);
  registerStockTools(server);
  registerBankAccountTools(server);
  registerBankRecordTools(server);
  registerProfileTools(server);
  registerCategoryTools(server);
  registerTaskTools(server);
  registerReminderTools(server);
  registerNutritionTools(server);
  registerHealthProfileTools(server);
  registerBodyScanTools(server);
  registerLabReportTools(server);
  registerWorkoutTools(server);
  registerDailyMetricsTools(server);
  registerSupplementPlanTools(server);
  registerHealthOverviewTools(server);
  registerEnergyTools(server);
  registerTravelTools(server);
  registerLifeDashboardTools(server);
  registerContentTemplateTools(server);
  registerTrainingTools(server);
  registerExerciseLibraryTools(server);
  registerCoachModeTools(server);
  registerInvestmentPlanTools(server);

  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // stateless mode
  });
  res.on('close', () => {
    transport.close();
  });
  await runAs(user, async () => {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });
});

app.listen(config.PORT, () => {
  console.log(`✅ myai-life-mcp running on http://localhost:${config.PORT}`);
  console.log(`   MCP endpoint : http://localhost:${config.PORT}/mcp`);
  console.log(`   Health check : http://localhost:${config.PORT}/health`);
  console.log(`   Members      : ${multiUserOn ? 'on (OAuth, by invite)' : 'off (owner only)'}`);
  runAs(ownerContext(), seedCoachModes).catch(err => console.error('Failed to seed coach modes:', err));
  startInvestmentScheduler();
  startHolidaySync();
  startPriceHistoryJob();
  if (multiUserOn) {
    accountsDb().catch(e => console.error('[accounts] schema init failed:', (e as Error).message));
    setInterval(() => cleanUpOAuth().catch(e => console.error('[oauth] clean-up failed:', (e as Error).message)), 3600_000);
  }
});

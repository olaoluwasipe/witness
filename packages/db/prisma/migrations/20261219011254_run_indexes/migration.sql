-- CreateIndex
CREATE INDEX "Case_workspaceId_idx" ON "Case"("workspaceId");

-- CreateIndex
CREATE INDEX "Run_caseId_createdAt_idx" ON "Run"("caseId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "Run_targetId_createdAt_idx" ON "Run"("targetId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "Run_status_createdAt_idx" ON "Run"("status", "createdAt");

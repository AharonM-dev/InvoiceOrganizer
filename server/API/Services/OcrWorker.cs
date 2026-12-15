using System.Text.Json;
using API.Constants;
using API.Data;
using API.DTOs.Documents;
using API.Hubs;
using API.Services.Extraction;
using API.Services.Invoices;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace API.Services
{
    /// <summary>
    /// Drains the background queue: extracts each uploaded document with the configured
    /// <see cref="IInvoiceExtractor"/>, stores the draft for review and notifies the owner via SignalR.
    /// A demo account's documents always go to <see cref="FakeInvoiceExtractor"/>, whatever
    /// <c>Extraction:Provider</c> says, so the public demo never reaches a paid provider (D-19).
    /// </summary>
    public class OcrWorker : BackgroundService
    {
        private readonly IBackgroundTaskQueue _taskQueue;
        private readonly IServiceScopeFactory _scopeFactory;
        private readonly ILogger<OcrWorker> _logger;
        private readonly IHubContext<OcrHub> _hubContext;

        public OcrWorker(
            IBackgroundTaskQueue taskQueue,
            IServiceScopeFactory scopeFactory,
            ILogger<OcrWorker> logger,
            IHubContext<OcrHub> hubContext)
        {
            _taskQueue = taskQueue;
            _scopeFactory = scopeFactory;
            _logger = logger;
            _hubContext = hubContext;
        }

        protected override async Task ExecuteAsync(CancellationToken stoppingToken)
        {
            _logger.LogInformation("OCR background worker is starting.");

            while (!stoppingToken.IsCancellationRequested)
            {
                Func<CancellationToken, ValueTask> workItem;
                try
                {
                    workItem = await _taskQueue.DequeueAsync(stoppingToken);
                }
                catch (OperationCanceledException)
                {
                    break;
                }

                try
                {
                    await workItem(stoppingToken);
                }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
                {
                    break;
                }
                catch (Exception ex)
                {
                    _logger.LogError(ex, "Error occurred executing background work item.");
                }
            }
        }

        public async Task ProcessDocumentAsync(int documentId, CancellationToken ct)
        {
            using var scope = _scopeFactory.CreateScope();
            var context = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var env = scope.ServiceProvider.GetRequiredService<IWebHostEnvironment>();
            var time = scope.ServiceProvider.GetRequiredService<TimeProvider>();

            var doc = await context.UploadedDocuments.FirstOrDefaultAsync(d => d.Id == documentId, ct);
            if (doc == null) return;

            var isDemo = await context.Users.AnyAsync(u => u.Id == doc.UserId && u.IsDemo, ct);
            IInvoiceExtractor extractor = isDemo
                ? scope.ServiceProvider.GetRequiredService<FakeInvoiceExtractor>()
                : scope.ServiceProvider.GetRequiredService<IInvoiceExtractor>();

            try
            {
                var webRootPath = env.WebRootPath ?? Path.Combine(env.ContentRootPath, "wwwroot");
                var fullPath = Path.Combine(webRootPath, doc.FilePath);
                var file = await File.ReadAllBytesAsync(fullPath, ct);

                var extracted = await extractor.ExtractAsync(file, DocumentMimeTypes.FromFileName(fullPath), ct);
                extracted.UploadedDocumentId = doc.Id;
                extracted.SupplierId = null;
                extracted.Items.ForEach(i => i.CategoryId = null);
                extracted.Warnings.AddRange(
                    ExtractedDataValidator.Validate(extracted, DateOnly.FromDateTime(time.GetLocalNow().DateTime),
                        scope.ServiceProvider.GetRequiredService<IOptions<AllocationNumberOptions>>().Value));

                doc.ExtractedJson = JsonSerializer.Serialize(extracted);
                doc.OcrStatus = OcrStatuses.PendingValidation;
                doc.ProcessedAt = DateTime.UtcNow;
                doc.ProcessingError = null;
                doc.FailureCode = null;
                await context.SaveChangesAsync(ct);

                await NotifyAsync(doc.UserId, new
                {
                    documentId = doc.Id,
                    status = OcrStatuses.PendingValidation,
                    warningCount = extracted.Warnings.Count
                }, ct);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                // Shutting down: leave the document as Pending. The in-memory queue is not durable.
                throw;
            }
            catch (Exception ex)
            {
                // Full details go to the log only; the client gets a safe, generic message.
                _logger.LogError(ex, "Failed to process document {DocumentId}", documentId);
                var (userMessage, failureCode) = ex is InvoiceExtractionException iex
                    ? (iex.UserMessage, iex.FailureCode)
                    : (InvoiceExtractionException.DefaultUserMessage, FailureCodes.Unreadable);

                doc.OcrStatus = OcrStatuses.Failed;
                doc.ProcessingError = userMessage;
                doc.FailureCode = failureCode;
                doc.ProcessedAt = DateTime.UtcNow;
                await context.SaveChangesAsync(CancellationToken.None);

                await NotifyAsync(doc.UserId, new
                {
                    documentId = doc.Id,
                    status = OcrStatuses.Failed,
                    processingError = userMessage
                }, CancellationToken.None);
            }
        }

        private async Task NotifyAsync(string? userId, object payload, CancellationToken ct)
        {
            if (string.IsNullOrEmpty(userId)) return;

            try
            {
                // SignalR's default user id is the NameIdentifier claim, the same value the
                // JoinUserGroup hub method uses as a group name, so no group membership is needed.
                await _hubContext.Clients.User(userId).SendAsync("OcrFinished", payload, ct);
            }
            catch (Exception ex)
            {
                // The draft is already stored; a missed notification must not fail the job.
                _logger.LogWarning(ex, "Failed to send OcrFinished notification to user {UserId}", userId);
            }
        }
    }
}

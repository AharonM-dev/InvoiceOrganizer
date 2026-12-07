using API.Data;
using API.Hubs;
using API.Constants;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using System.Text.Json;

namespace API.Services
{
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
            _logger.LogInformation("OCR Background Worker is starting.");

            while (!stoppingToken.IsCancellationRequested)
            {
                var workItem = await _taskQueue.DequeueAsync(stoppingToken);

                try
                {
                    await workItem(stoppingToken);
                }
                catch (Exception ex)
                {
                    _logger.LogError(ex, "Error occurred executing background work item.");
                }
            }
        }

        public async Task ProcessDocumentAsync(int documentId, CancellationToken ct)
        {
            using (var scope = _scopeFactory.CreateScope())
            {
                var _context = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var _ocrEngine = scope.ServiceProvider.GetRequiredService<IOcrEngine>();
                var _env = scope.ServiceProvider.GetRequiredService<IWebHostEnvironment>();

                var doc = await _context.UploadedDocuments
                    .FirstOrDefaultAsync(d => d.Id == documentId, ct);

                if (doc == null) return;

                try
                {
                    var webRootPath = _env.WebRootPath ?? Path.Combine(_env.ContentRootPath, "wwwroot");
                    var fullPath = Path.Combine(webRootPath, doc.FilePath);

                    var extracted = await _ocrEngine.ExtractInvoiceDataAsync(fullPath, doc.Id);
                    doc.ExtractedJson = JsonSerializer.Serialize(extracted);
                    doc.OcrStatus = OcrStatuses.PendingValidation;
                    doc.ProcessedAt = DateTime.UtcNow;

                    await _context.SaveChangesAsync(ct);

                    if (!string.IsNullOrEmpty(doc.UserId))
                    {
                        await _hubContext.Clients.Group(doc.UserId).SendAsync("OcrFinished", new
                        {
                            documentId = doc.Id,
                            status = OcrStatuses.PendingValidation
                        }, ct);
                    }
                }
                catch (Exception ex)
                {
                    _logger.LogError(ex, $"Failed to process document {documentId}");
                    doc.OcrStatus = OcrStatuses.Failed;
                    doc.ProcessingError = ex.Message;
                    await _context.SaveChangesAsync(ct);
                    if (!string.IsNullOrEmpty(doc.UserId))
                    {
                        await _hubContext.Clients.Group(doc.UserId).SendAsync("OcrFinished", new
                        {
                            documentId = doc.Id,
                            status = OcrStatuses.Failed,
                            processingError = ex.Message
                        }, ct);
                    }
                }
            }
        }
    }
}
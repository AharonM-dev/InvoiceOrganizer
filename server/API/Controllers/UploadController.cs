using API.Data;
using API.Entities;
using API.Services;
using API.Extensions;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Authorization;
using API.Constants;

namespace API.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    public class UploadController : ControllerBase
    {
        private readonly AppDbContext _context;
        private readonly IWebHostEnvironment _env;
        private readonly IBackgroundTaskQueue _queue;
        private readonly OcrWorker _ocrWorker;
        
        public UploadController(AppDbContext context, IWebHostEnvironment env, IBackgroundTaskQueue queue, OcrWorker ocrWorker)
        {
            _context = context;
            _env = env;
            _queue = queue;
            _ocrWorker = ocrWorker;
        }
        private static readonly string[] AllowedExtensions = [".pdf", ".jpg", ".jpeg", ".png", ".tiff"];
        private const long MaxFileSizeBytes = 10 * 1024 * 1024; // 10 MB

        [Authorize]
        [HttpPost]
        [Consumes("multipart/form-data")]
        public async Task<ActionResult<object>> UploadFile(IFormFile file)
        {
            if (file == null || file.Length == 0)
                return BadRequest("File is empty");

            var extension = Path.GetExtension(file.FileName).ToLowerInvariant();
            if (!AllowedExtensions.Contains(extension))
                return BadRequest($"File type not allowed. Allowed types: {string.Join(", ", AllowedExtensions)}");

            if (file.Length > MaxFileSizeBytes)
                return BadRequest("File size exceeds the 10 MB limit");
                
            var userId = User.GetUserId();

            var (relativePath, storedFileName) = await SaveFileAsync(file);

            var doc = new UploadedDocument
            {
                FilePath = relativePath,
                UploadedAt = DateTime.UtcNow,
                UserId = userId,
                OcrStatus = OcrStatuses.Pending
            };

            _context.UploadedDocuments.Add(doc);
            await _context.SaveChangesAsync();

            await _queue.QueueBackgroundWorkItemAsync(async token =>
            {
                await _ocrWorker.ProcessDocumentAsync(doc.Id, token);
            });
            
            return Ok(new
            {
                UploadedDocumentId = doc.Id,
                Status = doc.OcrStatus,
                FilePath = doc.FilePath
            });
        }

        private async Task<(string RelativePath, string StoredFileName)> SaveFileAsync(IFormFile file)
        {
            var uploadsFolder = Path.Combine("uploads", "invoices");
            var webRootPath = _env.WebRootPath ?? Path.Combine(_env.ContentRootPath, "wwwroot");
            var targetFolder = Path.Combine(webRootPath, uploadsFolder);

            Directory.CreateDirectory(targetFolder);

            var originalFileName = Path.GetFileName(file.FileName);
            var extension = Path.GetExtension(originalFileName);
            var storedFileName = $"{Guid.NewGuid()}{extension}";
            var fullPath = Path.Combine(targetFolder, storedFileName);

            using (var stream = new FileStream(fullPath, FileMode.Create))
            {
                await file.CopyToAsync(stream);
            }

            var relativePath = Path
                .Combine(uploadsFolder, storedFileName)
                .Replace("\\", "/");

            return (relativePath, storedFileName);
        }
    }
}

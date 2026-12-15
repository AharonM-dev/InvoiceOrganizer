using API.Data;
using Microsoft.EntityFrameworkCore;

namespace API.Services;

/// <summary>
/// Permanently deletes a user and everything they own: invoice items, invoices, suppliers, categories,
/// uploaded documents, reporting periods (by cascade) and the uploaded files on disk.
/// Used by <c>DELETE api/account</c> and by the demo cleanup job, so both delete the same way.
/// </summary>
public class AccountDeletion(AppDbContext context, IWebHostEnvironment env, ILogger<AccountDeletion> logger)
{
    /// <summary>Returns false when the user does not exist (nothing is deleted).</summary>
    public async Task<bool> DeleteAsync(string userId, CancellationToken ct = default)
    {
        if (!await context.Users.AnyAsync(u => u.Id == userId, ct))
            return false;

        List<string> filePaths;

        // Explicit deletes in FK order instead of relying on cascade configuration. Reporting periods and their
        // export snapshots go with the user through the database cascade (AppDbContext).
        await using (var tx = await context.Database.BeginTransactionAsync(ct))
        {
            // Read the file paths inside the transaction (SQLite's BEGIN IMMEDIATE holds off other writers), so an
            // upload saved meanwhile can't leave a file whose row is deleted, and before the rows are gone.
            filePaths = await context.UploadedDocuments
                .Where(d => d.UserId == userId)
                .Select(d => d.FilePath)
                .ToListAsync(ct);
            filePaths.AddRange(await context.Invoices
                .Where(i => i.UserId == userId && i.FilePath != null)
                .Select(i => i.FilePath!)
                .ToListAsync(ct));

            await context.InvoiceItems.Where(i => i.Invoice.UserId == userId).ExecuteDeleteAsync(ct);
            await context.Invoices.Where(i => i.UserId == userId).ExecuteDeleteAsync(ct);
            await context.Suppliers.Where(s => s.UserId == userId).ExecuteDeleteAsync(ct);
            await context.Categories.Where(c => c.UserId == userId).ExecuteDeleteAsync(ct);
            await context.UploadedDocuments.Where(d => d.UserId == userId).ExecuteDeleteAsync(ct);
            await context.Users.Where(u => u.Id == userId).ExecuteDeleteAsync(ct);
            await tx.CommitAsync(ct);
        }

        // Files go only after the DB commit: a failed transaction must not leave rows without files.
        DeleteUploadedFiles(filePaths);
        return true;
    }

    /// <summary>Deletes files by their stored paths, each confined to <c>wwwroot/uploads</c>; failures are logged.</summary>
    public void DeleteUploadedFiles(IEnumerable<string> relativePaths)
    {
        var webRoot = env.WebRootPath ?? Path.Combine(env.ContentRootPath, "wwwroot");

        foreach (var relativePath in relativePaths.Where(p => !string.IsNullOrWhiteSpace(p)).Distinct())
        {
            // Resolve and confine to the uploads folder, so a bad DB value can never delete anything else.
            if (!UploadPaths.TryResolve(webRoot, relativePath, out var fullPath))
            {
                logger.LogWarning("Skipped deleting a file outside the uploads folder: {Path}", relativePath);
                continue;
            }

            try
            {
                if (File.Exists(fullPath))
                    File.Delete(fullPath);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                // The account is already gone; an orphaned file is logged rather than failing the request.
                logger.LogWarning(ex, "Could not delete uploaded file {Path}", relativePath);
            }
        }
    }
}

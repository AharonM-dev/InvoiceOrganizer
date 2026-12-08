namespace API.Services;

/// <summary>
/// Maps a file path stored in the database (e.g. "uploads/invoices/&lt;guid&gt;.pdf") to a full path
/// on disk, confined to the uploads folder under the web root.
/// </summary>
public static class UploadPaths
{
    /// <summary>
    /// Returns false (and an empty <paramref name="fullPath"/>) when the stored path is empty, rooted,
    /// or would resolve outside <c>wwwroot/uploads/</c> (e.g. "../" traversal).
    /// </summary>
    public static bool TryResolve(string webRoot, string? storedPath, out string fullPath)
    {
        fullPath = string.Empty;
        if (string.IsNullOrWhiteSpace(storedPath) || Path.IsPathRooted(storedPath))
            return false;

        // The trailing separator stops a sibling like "uploads-evil/" from passing the prefix check.
        var uploadsRoot = Path.GetFullPath(Path.Combine(webRoot, "uploads")) + Path.DirectorySeparatorChar;
        var candidate = Path.GetFullPath(Path.Combine(webRoot, storedPath));

        // Ignore case to match Windows paths; on Linux the worst case is a sibling like "Uploads/", still inside wwwroot.
        if (!candidate.StartsWith(uploadsRoot, StringComparison.OrdinalIgnoreCase))
            return false;

        fullPath = candidate;
        return true;
    }
}

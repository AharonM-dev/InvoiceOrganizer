using API.Data;
using Microsoft.EntityFrameworkCore;

namespace API.Services;

public class CategoryAuthorization
{
    private readonly AppDbContext _context;

    public CategoryAuthorization(AppDbContext context)
    {
        _context = context;
    }

    public async Task<List<int>> GetForbiddenCategoryIdsAsync(string userId, IEnumerable<int> categoryIds)
    {
        var distinctCategoryIds = categoryIds.Distinct().ToList();
        if (!distinctCategoryIds.Any())
            return [];
        var allowedIds = await _context.Categories
            .Where(c => distinctCategoryIds.Contains(c.Id) &&
                        (c.UserId == userId || c.UserId == ""))
            .Select(c => c.Id)
            .ToListAsync();

        return distinctCategoryIds.Except(allowedIds).ToList();
    }
}
using Microsoft.EntityFrameworkCore;
using API.Entities;

namespace API.Data;

public class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    public DbSet<Supplier> Suppliers { set; get; }
    public DbSet<Invoice> Invoices { set; get; }
    public DbSet<InvoiceItem> InvoiceItems { set; get; }
    public DbSet<Category> Categories { set; get; }
    public DbSet<Users> Users { set; get; }
    public DbSet<UploadedDocument> UploadedDocuments { set; get; } = null!;

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        // Emails are normalized (trimmed, lowercase) before saving, so a plain unique index is enough.
        modelBuilder.Entity<Users>()
            .HasIndex(u => u.Email)
            .IsUnique();
    }

}

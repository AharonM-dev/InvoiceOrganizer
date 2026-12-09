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

        modelBuilder.Entity<Invoice>(invoice =>
        {
            // Enums are stored by name, so the rows stay readable and reordering members is safe.
            invoice.Property(i => i.Status).HasConversion<string>().HasMaxLength(20);
            invoice.Property(i => i.DocumentType).HasConversion<string>().HasMaxLength(30);
            invoice.Property(i => i.Currency).HasMaxLength(3);
            invoice.Property(i => i.AllocationNumber).HasMaxLength(20);

            // Deleting an uploaded document must never delete the invoice saved from it.
            invoice.HasOne(i => i.UploadedDocument)
                .WithMany()
                .HasForeignKey(i => i.UploadedDocumentId)
                .OnDelete(DeleteBehavior.SetNull);

            // CategoriesController refuses to delete a category that is still in use.
            invoice.HasOne(i => i.Category)
                .WithMany()
                .HasForeignKey(i => i.CategoryId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<InvoiceItem>()
            .HasOne(ii => ii.Category)
            .WithMany()
            .HasForeignKey(ii => ii.CategoryId)
            .OnDelete(DeleteBehavior.Restrict);

        modelBuilder.Entity<Supplier>(supplier =>
        {
            supplier.Property(s => s.TaxId).HasMaxLength(9);
            supplier.Property(s => s.DealerType).HasConversion<string>().HasMaxLength(20);

            // A supplier rule must not block deleting the category; it just stops applying.
            supplier.HasOne(s => s.DefaultCategory)
                .WithMany()
                .HasForeignKey(s => s.DefaultCategoryId)
                .OnDelete(DeleteBehavior.SetNull);

            // Lookups by tax id (resolver, duplicate check). Not unique: existing data may hold duplicates.
            supplier.HasIndex(s => new { s.UserId, s.TaxId });
        });
    }
}

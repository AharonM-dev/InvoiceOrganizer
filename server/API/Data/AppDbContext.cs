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
    public DbSet<ReportingPeriod> ReportingPeriods { set; get; } = null!;
    public DbSet<ReportingPeriodExportedInvoice> ReportingPeriodExportedInvoices { set; get; } = null!;

    // Here rather than in Program.cs: the test factory builds its own options. A connection opened outside EF (as the
    // migration tests pass in) gets no setup: the interceptor runs only when EF opens the connection.
    protected override void OnConfiguring(DbContextOptionsBuilder optionsBuilder) =>
        optionsBuilder.AddInterceptors(SqliteConnectionSetup.Instance);

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        // Emails are normalized (trimmed, lowercase) before saving, so a plain unique index is enough.
        modelBuilder.Entity<Users>(user =>
        {
            user.HasIndex(u => u.Email).IsUnique();
            user.Property(u => u.ReportingPeriod).HasConversion<string>().HasMaxLength(20);

            // The demo cleanup job looks for old demo accounts.
            user.HasIndex(u => new { u.IsDemo, u.CreatedAt });
        });

        modelBuilder.Entity<ReportingPeriod>(period =>
        {
            // One record per user and exact span (see ReportingPeriod remarks).
            period.HasIndex(p => new { p.UserId, p.Start, p.End }).IsUnique();

            // Deleting the account removes its period records too.
            period.HasOne(p => p.User)
                .WithMany()
                .HasForeignKey(p => p.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            period.HasMany(p => p.ExportedInvoices)
                .WithOne(e => e.ReportingPeriod)
                .HasForeignKey(e => e.ReportingPeriodId)
                .OnDelete(DeleteBehavior.Cascade);
        });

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

        modelBuilder.Entity<UploadedDocument>()
            .Property(d => d.FailureCode).HasMaxLength(40);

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

    public override int SaveChanges(bool acceptAllChangesOnSuccess)
    {
        StampInvoices();
        return base.SaveChanges(acceptAllChangesOnSuccess);
    }

    public override Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken cancellationToken = default)
    {
        StampInvoices();
        return base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
    }

    /// <summary>
    /// Sets <see cref="Invoice.CreatedAt"/> and <see cref="Invoice.UpdatedAt"/> for every path that saves an
    /// invoice, so no controller has to. A changed, added or removed line counts as a change to its invoice.
    /// Bulk <c>ExecuteUpdate</c>/<c>ExecuteDelete</c> calls bypass the change tracker and are not stamped.
    /// </summary>
    private void StampInvoices()
    {
        var now = DateTime.UtcNow;
        var changed = new HashSet<Invoice>(ReferenceEqualityComparer.Instance);

        foreach (var entry in ChangeTracker.Entries<Invoice>())
        {
            if (entry.State == EntityState.Added)
            {
                entry.Entity.CreatedAt = now;
                changed.Add(entry.Entity);
            }
            else if (entry.State == EntityState.Modified)
                changed.Add(entry.Entity);
        }

        // Saving an invoice replaces all its lines (InvoiceInput.ApplyTo), so the removed and added lines are
        // compared: a save that puts back the same lines is not a change.
        var replacedLines = new Dictionary<Invoice, (List<LineKey> Removed, List<LineKey> Added)>(ReferenceEqualityComparer.Instance);
        foreach (var entry in ChangeTracker.Entries<InvoiceItem>())
        {
            if (entry.State is not (EntityState.Added or EntityState.Modified or EntityState.Deleted))
                continue;

            var invoice = entry.Entity.Invoice ?? FindTrackedInvoice(entry.OriginalValues.GetValue<int>(nameof(InvoiceItem.InvoiceId)));
            if (invoice is null || Entry(invoice).State == EntityState.Deleted)
                continue;

            if (entry.State == EntityState.Modified)
            {
                changed.Add(invoice);
                continue;
            }

            if (!replacedLines.TryGetValue(invoice, out var lines))
                replacedLines[invoice] = lines = ([], []);
            var item = entry.Entity;
            (entry.State == EntityState.Added ? lines.Added : lines.Removed)
                .Add(new LineKey(item.Name, item.Price, item.Quantity, item.CategoryId));
        }

        foreach (var (invoice, lines) in replacedLines)
        {
            if (!lines.Removed.Order().SequenceEqual(lines.Added.Order()))
                changed.Add(invoice);
        }

        foreach (var invoice in changed)
            invoice.UpdatedAt = now;
    }

    /// <summary>What makes two invoice lines the same for <see cref="StampInvoices"/>.</summary>
    private readonly record struct LineKey(string Name, decimal Price, decimal Quantity, int? CategoryId) : IComparable<LineKey>
    {
        public int CompareTo(LineKey other)
        {
            var byName = string.CompareOrdinal(Name, other.Name);
            return byName != 0 ? byName : (Price, Quantity, CategoryId).CompareTo((other.Price, other.Quantity, other.CategoryId));
        }
    }

    private Invoice? FindTrackedInvoice(int id) =>
        ChangeTracker.Entries<Invoice>().Select(e => e.Entity).FirstOrDefault(i => i.Id == id);
}

/* eslint-disable react-hooks/set-state-in-effect */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState, useEffect, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  Users as UsersIcon,
  Plus,
  Search,
  Trash2,
  Edit,
  UserCircle,
  Shield,
  Filter,
  X,
  Mail,
  Phone,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { formatFullName } from "@/lib/name-utils";
import {
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableRow,
  TableCell,
  TablePagination,
  TableEmpty,
} from "@/components/ui/table";
import { userService, roleService } from "@/services/api.service";
import type { UserRead, RoleRead, RoleWithPermissions } from "@/types/api";
import toast from "react-hot-toast";
import UserDialog from "./UserDialog";
import { UserDetailsCard } from "./UserDetailsCard";
import { useLanguageStore } from "@/store/languageStore";
import { useDebounce } from "@/hooks/useDebounce";
import { usePermissions } from "@/hooks/usePermissions";
import { statusTone } from "@/lib/tone";

const Users = () => {
  const { t } = useLanguageStore();
  const { isReadOnly } = usePermissions();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<string>("all");
  const [roleId, setRoleId] = useState<string>("all");
  const [page, setPage] = useState(1);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<UserRead | null>(null);
  const [selectedUserForCard, setSelectedUserForCard] =
    useState<UserRead | null>(null);

  const debouncedSearch = useDebounce(search, 500);

  // Helper for Cyrillic to Latin
  const cyrillicToLatin = (text: string) => {
    const map: Record<string, string> = {
      А: "A",
      а: "a",
      Б: "B",
      б: "b",
      В: "V",
      в: "v",
      Г: "G",
      г: "g",
      Д: "D",
      д: "d",
      Е: "E",
      е: "e",
      Ё: "Yo",
      ё: "yo",
      Ж: "J",
      ж: "j",
      З: "Z",
      з: "z",
      И: "I",
      и: "i",
      Й: "Y",
      й: "y",
      К: "K",
      к: "k",
      Л: "L",
      л: "l",
      М: "M",
      м: "m",
      Н: "N",
      н: "n",
      О: "O",
      о: "o",
      П: "P",
      п: "p",
      Р: "R",
      р: "r",
      С: "S",
      с: "s",
      Т: "T",
      т: "t",
      У: "U",
      у: "u",
      Ф: "F",
      ф: "f",
      Х: "X",
      х: "x",
      Ц: "Ts",
      ц: "ts",
      Ч: "Ch",
      ч: "ch",
      Ш: "Sh",
      ш: "sh",
      Щ: "Sh",
      щ: "sh",
      Ъ: "'",
      ъ: "'",
      Ы: "I",
      ы: "i",
      Ь: "",
      ь: "",
      Э: "E",
      э: "e",
      Ю: "Yu",
      ю: "yu",
      Я: "Ya",
      я: "ya",
      Ғ: "G'",
      ғ: "g'",
      Қ: "Q",
      қ: "q",
      Ҳ: "H",
      ҳ: "h",
      Ў: "O'",
      ў: "o'",
    };
    return text
      .split("")
      .map((char) => map[char] || char)
      .join("");
  };

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, status, roleId]);

  // Fetch roles for filter
  const { data: rolesData } = useQuery({
    queryKey: ["roles", "options"],
    queryFn: () => roleService.getRoles({}).then((res) => Array.isArray(res.data) ? res.data : []),
  });

  // Fetch ALL users for client-side filtering
  const {
    data: allUsersData,
    isLoading,
    refetch,
  } = useQuery({
    queryKey: ["all-users"],
    queryFn: async () => {
      let allUsers: UserRead[] = [];
      let currentPage = 1;
      let hasMore = true;

      while (hasMore) {
        const response = await userService.getUsers({
          page: currentPage,
          page_size: 100,
        });
        if (response.data && response.data.length > 0) {
          allUsers = [...allUsers, ...response.data];
          if (response.meta && currentPage < response.meta.total_pages) {
            currentPage++;
          } else {
            hasMore = false;
          }
        } else {
          hasMore = false;
        }
      }
      return { data: allUsers };
    },
  });

  // Filter and paginate users on client side
  const { data, stats } = useMemo(() => {
    if (!allUsersData?.data)
      return {
        data: { data: [], meta: { total: 0, total_pages: 0 } },
        stats: { total: 0, active: 0, admins: 0 },
      };

    let filtered = allUsersData.data;

    // Filter by search (Name, Email, Phone) - supports Cyrillic/Latin
    if (debouncedSearch) {
      const searchLower = debouncedSearch.toLowerCase();
      const searchLatin = cyrillicToLatin(debouncedSearch).toLowerCase();

      filtered = filtered.filter((user) => {
        const fullName = (user.full_name || "").toLowerCase();
        const email = (user.email || "").toLowerCase();
        const phone = (user.phone || "").toLowerCase();

        return (
          fullName.includes(searchLower) ||
          fullName.includes(searchLatin) ||
          email.includes(searchLower) ||
          phone.includes(searchLower)
        );
      });
    }

    // Filter by status
    if (status !== "all") {
      filtered = filtered.filter((user) => user.status === status);
    }

    // Filter by role
    if (roleId !== "all") {
      const rId = parseInt(roleId, 10);
      filtered = filtered.filter((user) =>
        user.roles?.some((r) => r.id === rId),
      );
    }

    const total = filtered.length;
    const totalPages = Math.ceil(total / 10);
    const paginated = filtered.slice((page - 1) * 10, page * 10);

    // Calculate stats from ALL data (not just filtered)
    const allStats = {
      total: allUsersData.data.length,
      active: allUsersData.data.filter((u) => u.status === "active").length,
      admins: allUsersData.data.filter((u) => u.is_super_admin).length,
    };

    return {
      data: {
        data: paginated,
        meta: {
          total,
          total_pages: totalPages,
          page,
          page_size: 10,
        },
      },
      stats: allStats,
    };
  }, [allUsersData, debouncedSearch, status, roleId, page]);

  // Delete mutation
  const deleteMutation = useMutation({
    mutationFn: (id: number) => userService.deleteUser(id),
    onSuccess: () => {
      toast.success(t("userDeletedSuccessfully"));
      queryClient.invalidateQueries({ queryKey: ["all-users"] });
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || t("failedToDeleteUser"));
    },
  });

  const handleEdit = (user: UserRead) => {
    setSelectedUser(user);
    setIsDialogOpen(true);
  };

  const handleDelete = (user: UserRead) => {
    if (user.is_super_admin) {
      toast.error(t("cannotDeleteSuperAdmin"));
      return;
    }

    if (
      confirm(
        `${t("areYouSureDeleteUser")} ${formatFullName(user.full_name)}?`,
      )
    ) {
      deleteMutation.mutate(user.id);
    }
  };

  const handleViewDetails = (user: UserRead) => {
    setSelectedUserForCard(user);
  };

  const handleDialogClose = () => {
    setIsDialogOpen(false);
    setSelectedUser(null);
  };

  const clearFilters = () => {
    setSearch("");
    setStatus("all");
    setRoleId("all");
  };

  const hasActiveFilters = search || status !== "all" || roleId !== "all";

  const getStatusBadge = (userStatus: string) => {
    const styles: Record<string, string> = {
      active:
        "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400",
      inactive:
        "bg-gray-100 text-gray-700 dark:bg-gray-900/30 dark:text-gray-400",
      suspended:
        "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400",
      deleted:
        "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
    };

    const style = styles[userStatus] || styles.inactive;

    return (
      <Badge className={`${style} border-0`}>
        {t(userStatus as any) || userStatus}
      </Badge>
    );
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="space-y-6"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-3 rounded-xl bg-gradient-to-br from-blue-500 to-blue-600 shadow-lg">
            <UsersIcon className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-foreground">
              {t("userManagement")}
            </h1>
            <p className="text-muted-foreground">
              {t("viewCreateManageUsers")}
            </p>
          </div>
        </div>

        {!isReadOnly && (
          <Button
            onClick={() => {
              setSelectedUser(null);
              setIsDialogOpen(true);
            }}
            className="gap-2"
          >
            <Plus className="w-4 h-4" />
            {t("addUser")}
          </Button>
        )}
      </div>

      {/* Stats */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.1 }}
        className="grid grid-cols-1 sm:grid-cols-3 gap-4"
      >
        <Card tone="accent" lift className="stat-card">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">
                  {t("totalUsers")}
                </p>
                <p className="text-2xl font-bold text-foreground mt-1">
                  {stats.total}
                </p>
              </div>
              <div className="stat-icon p-3 rounded-xl">
                <UsersIcon className="w-6 h-6" />
              </div>
            </div>
          </CardContent>
        </Card>
        <Card tone="green" lift className="stat-card">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">
                  {t("activeUsers")}
                </p>
                <p className="text-2xl font-bold text-foreground mt-1">
                  {stats.active}
                </p>
              </div>
              <div className="stat-icon p-3 rounded-xl">
                <UserCircle className="w-6 h-6" />
              </div>
            </div>
          </CardContent>
        </Card>
        <Card tone="amber" lift className="stat-card">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">
                  {t("superAdmins")}
                </p>
                <p className="text-2xl font-bold text-foreground mt-1">
                  {stats.admins}
                </p>
              </div>
              <div className="stat-icon p-3 rounded-xl">
                <Shield className="w-6 h-6" />
              </div>
            </div>
          </CardContent>
        </Card>
      </motion.div>

      {/* Filters */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.2 }}
      >
        <Card>
          <CardContent className="p-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              {/* Search */}
              <div className="relative md:col-span-2">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input
                  placeholder={t("searchByName")}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-10"
                />
              </div>

              {/* Status Filter */}
              <Select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="all">{t("allStatuses")}</option>
                <option value="active">{t("active")}</option>
                <option value="inactive">{t("inactive")}</option>
                <option value="suspended">{t("suspended")}</option>
              </Select>

              {/* Role Filter */}
              <div className="flex gap-2">
                <Select
                  value={roleId}
                  onChange={(e) => setRoleId(e.target.value)}
                  className="flex-1"
                >
                  <option value="all">{t("allRoles")}</option>
                  {Array.isArray(rolesData) && rolesData.map((role: RoleWithPermissions) => (
                    <option key={role.id} value={role.id}>
                      {role.name}
                    </option>
                  ))}
                </Select>

                {hasActiveFilters && (
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={clearFilters}
                    title={t("clearFilters")}
                  >
                    <X className="w-4 h-4" />
                  </Button>
                )}
              </div>
            </div>

            {hasActiveFilters && (
              <div className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
                <Filter className="w-4 h-4" />
                <span>{t("activeFilters")}</span>
                {search && (
                  <Badge variant="secondary">
                    {t("search")}: {search}
                  </Badge>
                )}
                {status !== "all" && (
                  <Badge variant="secondary">
                    {t("status")}: {status}
                  </Badge>
                )}
                {roleId !== "all" && (
                  <Badge variant="secondary">
                    {t("role")}:{" "}
                    {rolesData?.find((r) => r.id === parseInt(roleId))?.name}
                  </Badge>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </motion.div>

      {/* Users Table */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.3 }}
      >
        <Card>
          <CardHeader className="border-b border-border">
            <CardTitle className="text-lg">{t("allUsers")}</CardTitle>
          </CardHeader>
          <Table isLoading={isLoading}>
            <TableHeader>
              <TableRow>
                <TableHead>{t("user")}</TableHead>
                <TableHead className="hidden md:table-cell">
                  {t("contact")}
                </TableHead>
                <TableHead className="hidden lg:table-cell">
                  {t("role")}
                </TableHead>
                <TableHead>{t("status")}</TableHead>
                <TableHead className="text-right [&>div]:justify-end">
                  {t("actions")}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data?.data && data.data.length > 0 ? (
                data.data.map((user: UserRead) => (
                  <TableRow
                    key={user.id}
                    tone={user.is_super_admin ? "gold" : statusTone(user.status)}
                    onClick={() => handleViewDetails(user)}
                    className="cursor-pointer"
                  >
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center text-white font-semibold text-sm flex-shrink-0">
                          {user.full_name?.charAt(0) || "U"}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="font-medium text-foreground truncate">
                              {formatFullName(user.full_name)}
                            </p>
                            {user.is_super_admin && (
                              <Badge className="bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400 border-0 text-xs gap-1">
                                <Shield className="w-3 h-3" />
                                {t("admin")}
                              </Badge>
                            )}
                          </div>
                          <p className="text-sm text-muted-foreground md:hidden truncate">
                            {user.email}
                          </p>
                        </div>
                      </div>
                    </TableCell>

                    <TableCell className="hidden md:table-cell">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 text-sm">
                          <Mail className="w-4 h-4 text-muted-foreground" />
                          <span className="text-foreground">{user.email}</span>
                        </div>
                        <div className="flex items-center gap-2 text-sm">
                          <Phone className="w-4 h-4 text-muted-foreground" />
                          <span className="text-muted-foreground">
                            {user.phone}
                          </span>
                        </div>
                      </div>
                    </TableCell>

                    <TableCell className="hidden lg:table-cell">
                      {user.roles && user.roles.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {user.roles.map((role: RoleRead) => (
                            <Badge key={role.id} variant="outline">
                              {role.name}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        <span className="text-sm text-muted-foreground">
                          {t("noRole")}
                        </span>
                      )}
                    </TableCell>

                    <TableCell>{getStatusBadge(user.status)}</TableCell>

                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        {!isReadOnly && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleEdit(user);
                            }}
                            className="h-8 w-8 p-0"
                            title={t("editUser")}
                          >
                            <Edit className="w-4 h-4" />
                          </Button>
                        )}
                        {!isReadOnly && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDelete(user);
                            }}
                            className="h-8 w-8 p-0 text-red-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20"
                            title={t("deleteUser")}
                            disabled={user.is_super_admin}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              ) : (
                <TableEmpty
                  icon={<UserCircle className="w-12 h-12" />}
                  title={t("noUsersFound")}
                  description={
                    hasActiveFilters
                      ? t("tryAdjustingFilters")
                      : t("getStartedByAddingUser")
                  }
                  action={
                    hasActiveFilters ? (
                      <Button variant="outline" onClick={clearFilters}>
                        {t("clearFilters")}
                      </Button>
                    ) : (
                      !isReadOnly && (
                        <Button
                          onClick={() => {
                            setSelectedUser(null);
                            setIsDialogOpen(true);
                          }}
                        >
                          <Plus className="w-4 h-4 mr-2" />
                          {t("addUser")}
                        </Button>
                      )
                    )
                  }
                />
              )}
            </TableBody>
          </Table>
          {data?.meta && data.meta.total_pages > 1 && (
            <TablePagination
              currentPage={page}
              totalPages={data.meta.total_pages}
              totalItems={data.meta.total}
              pageSize={10}
              onPageChange={setPage}
            />
          )}
        </Card>
      </motion.div>

      {/* User Dialog */}
      <UserDialog
        open={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        user={selectedUser}
        onSuccess={() => {
          refetch();
          handleDialogClose();
        }}
      />

      {/* User Details Card - Modal Overlay */}
      {selectedUserForCard && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
          onClick={() => setSelectedUserForCard(null)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            transition={{ delay: 0.1 }}
            onClick={(e) => e.stopPropagation()}
          >
            <UserDetailsCard
              user={selectedUserForCard}
              onClose={() => setSelectedUserForCard(null)}
            />
          </motion.div>
        </motion.div>
      )}
    </motion.div>
  );
};

export default Users;

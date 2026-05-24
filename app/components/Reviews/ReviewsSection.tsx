"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { auth, db, storage } from "@/app/firebase/firebase";
import { onAuthStateChanged, updateProfile, User } from "firebase/auth";
import {
  collection,
  addDoc,
  getDocs,
  query,
  orderBy,
  limit as limitQuery,
  serverTimestamp,
  DocumentData,
} from "firebase/firestore";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { FiStar, FiCamera, FiX, FiCheck, FiUpload, FiUser } from "react-icons/fi";
import { MdOutlineRateReview } from "react-icons/md";
import toast, { Toaster } from "react-hot-toast";
import { useTheme } from "@/app/context/ThemeContext";
import { useRouter } from "next/navigation";
import Image from "next/image";

type ReviewType = {
  id?: string;
  name: string;
  email: string;
  rating: number;
  review: string;
  photo?: string;
  createdAt: any;
  userId?: string;
};

type ReviewsProps = {
  maxReviews?: number;
  showViewAllButton?: boolean;
  autoRefresh?: boolean;
};

type UploadState = {
  progress: number;
  isUploading: boolean;
  error?: string;
};

export default function ReviewsSection({ 
  maxReviews = 4, 
  showViewAllButton = true,
  autoRefresh = true 
}: ReviewsProps) {
  const [user, setUser] = useState<User | null>(null);
  const [reviews, setReviews] = useState<ReviewType[]>([]);
  const [showModal, setShowModal] = useState(false);
  const [rating, setRating] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);
  const [reviewText, setReviewText] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [loading, setLoading] = useState({
    submit: false,
    fetch: true,
    auth: true,
  });
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [uploadState, setUploadState] = useState<UploadState>({ 
    progress: 0, 
    isUploading: false 
  });
  const { theme } = useTheme();
  const router = useRouter();

  // Calculate average rating
  const avgRating = useMemo(() => {
    if (reviews.length === 0) return 0;
    const total = reviews.reduce((sum, review) => sum + (review.rating || 0), 0);
    return Math.round((total / reviews.length) * 10) / 10;
  }, [reviews]);

  // Calculate rating distribution
  const ratingDistribution = useMemo(() => {
    const distribution = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    reviews.forEach(review => {
      if (review.rating >= 1 && review.rating <= 5) {
        distribution[review.rating as keyof typeof distribution]++;
      }
    });
    return distribution;
  }, [reviews]);

  // Format timestamp
  const formatTime = useCallback((createdAt: any) => {
    if (!createdAt) return "Recently";
    
    const date = createdAt?.toDate ? createdAt.toDate() : new Date(createdAt);
    if (isNaN(date.getTime())) return "Recently";
    
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffSec = Math.floor(diffMs / 1000);
    const diffMin = Math.floor(diffSec / 60);
    const diffHour = Math.floor(diffMin / 60);
    const diffDay = Math.floor(diffHour / 24);
    
    if (diffSec < 60) return "Just now";
    if (diffMin < 60) return `${diffMin}m ago`;
    if (diffHour < 24) return `${diffHour}h ago`;
    if (diffDay < 7) return `${diffDay}d ago`;
    
    return date.toLocaleDateString("en-US", { 
      month: "short", 
      day: "numeric",
      year: diffDay > 365 ? "numeric" : undefined
    });
  }, []);

  // Toggle review expansion
  const toggleExpand = useCallback((id?: string) => {
    if (!id) return;
    setExpanded(prev => ({ ...prev, [id]: !prev[id] }));
  }, []);

  // Auth state listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      try {
        if (currentUser) {
          // Ensure user has display name
          if (!currentUser.displayName || currentUser.displayName.trim() === "") {
            await updateProfile(currentUser, { 
              displayName: currentUser.email?.split("@")[0] || "User" 
            });
          }
        }
        setUser(currentUser);
      } catch (error) {
        console.error("Auth error:", error);
        toast.error("Authentication error");
      } finally {
        setLoading(prev => ({ ...prev, auth: false }));
      }
    });
    
    return () => unsubscribe();
  }, []);

  // Fetch reviews
  const fetchReviews = useCallback(async () => {
    try {
      setLoading(prev => ({ ...prev, fetch: true }));
      const q = query(
        collection(db, "testimonials"),
        orderBy("createdAt", "desc"),
        ...(maxReviews ? [limitQuery(maxReviews)] : [])
      );
      
      const snapshot = await getDocs(q);
      const reviewsData = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data() as ReviewType,
      }));
      
      setReviews(reviewsData);
    } catch (error) {
      console.error("Error fetching reviews:", error);
      toast.error("Failed to load reviews");
    } finally {
      setLoading(prev => ({ ...prev, fetch: false }));
    }
  }, [maxReviews]);

  useEffect(() => {
    fetchReviews();
    
    // Auto-refresh every 30 seconds if enabled
    let interval: NodeJS.Timeout;
    if (autoRefresh) {
      interval = setInterval(fetchReviews, 30000);
    }
    
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [fetchReviews, autoRefresh]);

  // Handle photo selection
  const handlePhotoChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate file size (max 5MB)
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Image must be less than 5MB");
      return;
    }

    // Validate file type
    if (!file.type.startsWith("image/")) {
      toast.error("Please select an image file");
      return;
    }

    setPhoto(file);
    
    // Create preview
    const reader = new FileReader();
    reader.onloadend = () => {
      setPhotoPreview(reader.result as string);
    };
    reader.readAsDataURL(file);
  }, []);

  // Remove selected photo
  const removePhoto = useCallback(() => {
    setPhoto(null);
    setPhotoPreview(null);
  }, []);

  // Submit review
  const handleSubmit = async () => {
    if (!user) {
      toast.error("Please log in to submit a review");
      return;
    }
    
    if (!rating) {
      toast.error("Please select a rating");
      return;
    }
    
    if (!reviewText.trim()) {
      toast.error("Please write your review");
      return;
    }
    
    if (reviewText.trim().length < 10) {
      toast.error("Review must be at least 10 characters");
      return;
    }
    
    setLoading(prev => ({ ...prev, submit: true }));
    setUploadState({ progress: 0, isUploading: true });

    try {
      let photoURL = "";
      
      // Upload photo if selected
      if (photo) {
        try {
          setUploadState(prev => ({ ...prev, progress: 30 }));
          const photoName = `${Date.now()}_${user.uid}_${photo.name.replace(/\s+/g, "_")}`;
          const photoRef = ref(storage, `testimonials/${photoName}`);
          
          // Simulate upload progress
          const uploadTask = uploadBytes(photoRef, photo);
          setUploadState(prev => ({ ...prev, progress: 70 }));
          
          await uploadTask;
          photoURL = await getDownloadURL(photoRef);
          setUploadState(prev => ({ ...prev, progress: 100 }));
        } catch (uploadError) {
          console.error("Photo upload error:", uploadError);
          toast.error("Failed to upload photo. Review will be submitted without photo.");
        }
      }

      // Submit review to Firestore
      const reviewData = {
        name: user.displayName || "Anonymous",
        email: user.email,
        rating,
        review: reviewText.trim(),
        photo: photoURL,
        userId: user.uid,
        createdAt: serverTimestamp(),
      };

      await addDoc(collection(db, "testimonials"), reviewData);

      // Success
      toast.success(
        <div className="flex items-center gap-2">
          <FiCheck className="text-green-500" />
          Review submitted successfully!
        </div>,
        { duration: 3000 }
      );

      // Reset form
      setRating(0);
      setReviewText("");
      setPhoto(null);
      setPhotoPreview(null);
      setShowModal(false);
      setUploadState({ progress: 0, isUploading: false });

      // Refresh reviews
      await fetchReviews();

    } catch (error: any) {
      console.error("Review submission error:", error);
      
      let errorMessage = "Failed to submit review. Please try again.";
      if (error.code === "permission-denied") {
        errorMessage = "You don't have permission to submit a review.";
      } else if (error.code === "unavailable") {
        errorMessage = "Network error. Please check your connection.";
      }
      
      toast.error(errorMessage);
    } finally {
      setLoading(prev => ({ ...prev, submit: false }));
      setUploadState({ progress: 0, isUploading: false });
    }
  };

  // Handle modal close
  const handleModalClose = useCallback(() => {
    if (!loading.submit && !uploadState.isUploading) {
      setShowModal(false);
      setRating(0);
      setReviewText("");
      setPhoto(null);
      setPhotoPreview(null);
    }
  }, [loading.submit, uploadState.isUploading]);

  // Render stars
  const renderStars = (rating: number, size: "sm" | "md" | "lg" = "md") => {
    const sizeClasses = {
      sm: "text-lg",
      md: "text-xl",
      lg: "text-2xl"
    };
    
    return (
      <div className="flex gap-0.5">
        {[1, 2, 3, 4, 5].map((star) => (
          <FiStar
            key={star}
            className={`${star <= rating ? "text-yellow-400 fill-yellow-400" : "text-gray-300"} ${sizeClasses[size]} transition-transform hover:scale-110`}
          />
        ))}
      </div>
    );
  };

  // Get initials for avatar
  const getInitials = (name: string) => {
    return name
      .split(" ")
      .map(word => word[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);
  };

  const displayedReviews = maxReviews ? reviews.slice(0, maxReviews) : reviews;

  return (
    <section 
      className="max-w-7xl mx-auto py-12 px-4 sm:px-6 lg:px-8"
      aria-labelledby="reviews-heading"
      aria-label="Customer reviews"
    >
      {/* <Toaster 
        position="top-right"
        toastOptions={{
          duration: 4000,
          style: {
            background: theme === 'dark' ? '#333' : '#fff',
            color: theme === 'dark' ? '#fff' : '#333',
          },
        }}
      /> */}

      {/* Header */}
      <div className="text-center mb-12">
        <h2 
          id="reviews-heading" 
          className="text-4xl md:text-5xl font-bold bg-gradient-to-r from-[#B85C1B] to-[#E67E22] bg-clip-text text-transparent mb-4"
        >
          Customer Reviews
        </h2>
        <p className="text-gray-600 dark:text-gray-300 text-lg max-w-2xl mx-auto mb-8">
          Hear what our customers have to say about their experience
        </p>

        {/* Stats */}
        <div className="flex flex-col sm:flex-row items-center justify-center gap-8 mb-8">
          <div className="text-center">
            <div className="text-5xl font-bold text-[#B85C1B]">{avgRating.toFixed(1)}</div>
            <div className="flex justify-center mt-2">{renderStars(avgRating, "lg")}</div>
            <p className="text-gray-600 dark:text-gray-300 mt-2">
              Based on {reviews.length} review{reviews.length !== 1 ? 's' : ''}
            </p>
          </div>

          {/* Rating Distribution */}
          <div className="space-y-2">
            {[5, 4, 3, 2, 1].map((star) => (
              <div key={star} className="flex items-center gap-3">
                <span className="text-sm text-gray-600 dark:text-gray-300 w-4">{star}</span>
                {renderStars(star, "sm")}
                <div className="w-32 h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                  <div 
                    className="h-full bg-yellow-400 rounded-full transition-all duration-500"
                    style={{ 
                      width: `${reviews.length ? (ratingDistribution[star as keyof typeof ratingDistribution] / reviews.length) * 100 : 0}%` 
                    }}
                  />
                </div>
                <span className="text-sm text-gray-600 dark:text-gray-300 w-8 text-right">
                  {ratingDistribution[star as keyof typeof ratingDistribution]}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* CTA Buttons */}
        <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
          <button
            onClick={() => setShowModal(true)}
            disabled={!user || loading.fetch}
            className={`
              group px-6 py-3 rounded-xl font-semibold transition-all duration-300
              flex items-center justify-center gap-3 min-w-[200px]
              ${user 
                ? "bg-gradient-to-r from-[#B85C1B] to-[#E67E22] text-white hover:shadow-lg hover:shadow-orange-200 hover:-translate-y-0.5" 
                : "bg-gray-200 dark:bg-gray-700 text-gray-400 dark:text-gray-500 cursor-not-allowed"
              }
              disabled:opacity-50 disabled:cursor-not-allowed
            `}
            aria-label="Write a review"
          >
            <MdOutlineRateReview className="text-xl" />
            <span>Write a Review</span>
          </button>
          
          {showViewAllButton && reviews.length > 0 && (
            <button 
              onClick={() => router.push("/testimonials")}
              className="px-6 py-3 border-2 border-[#B85C1B] text-[#B85C1B] dark:text-orange-300 
                       rounded-xl font-semibold hover:bg-[#B85C1B] hover:text-white 
                       dark:hover:bg-orange-700 transition-all duration-300 
                       hover:-translate-y-0.5 min-w-[200px]"
              aria-label="View all reviews"
            >
              View All Reviews
            </button>
          )}
        </div>
      </div>

      {/* Auth Notice */}
      {!user && !loading.auth && (
        <div className="text-center mb-8 p-4 bg-blue-50 dark:bg-blue-900/20 rounded-xl border border-blue-200 dark:border-blue-800">
          <p className="text-blue-700 dark:text-blue-300">
            Please log in to submit your review and help others make better decisions.
          </p>
        </div>
      )}

      {/* Reviews Grid */}
      {loading.fetch ? (
        <div className="flex justify-center items-center py-20">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#B85C1B]"></div>
        </div>
      ) : displayedReviews.length === 0 ? (
        <div className="text-center py-16">
          <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-gray-100 dark:bg-gray-800 mb-6">
            <MdOutlineRateReview className="text-3xl text-gray-400" />
          </div>
          <h3 className="text-2xl font-bold text-gray-700 dark:text-gray-300 mb-3">
            No Reviews Yet
          </h3>
          <p className="text-gray-600 dark:text-gray-400 max-w-md mx-auto mb-8">
            Be the first to share your experience and help others make informed decisions.
          </p>
          <button
            onClick={() => setShowModal(true)}
            disabled={!user}
            className={`
              px-6 py-3 rounded-xl font-semibold transition-all
              ${user 
                ? "bg-[#B85C1B] text-white hover:bg-[#E67E22]" 
                : "bg-gray-200 text-gray-400 cursor-not-allowed"
              }
            `}
          >
            Be the First Reviewer
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 mb-12">
            {displayedReviews.map((review) => (
              <article
                key={review.id}
                className="group relative bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 
                         dark:border-gray-700 p-6 transition-all duration-300 hover:shadow-xl 
                         hover:border-[#B85C1B]/30 hover:-translate-y-1 flex flex-col h-full"
                aria-labelledby={`review-${review.id}-title`}
              >
                {/* Rating */}
                <div className="mb-4">
                  {renderStars(review.rating)}
                </div>

                {/* Review Text */}
                <div className="flex-grow mb-6">
                  <p className={`text-gray-700 dark:text-gray-300 ${
                    review.review.length > 150 && !expanded[review.id ?? ""] 
                      ? "line-clamp-4" 
                      : ""
                  }`}>
                    {review.review}
                    {review.review.length > 150 && !expanded[review.id ?? ""] && (
                      <span className="text-gray-500">...</span>
                    )}
                  </p>
                  {review.review.length > 150 && (
                    <button
                      onClick={() => toggleExpand(review.id)}
                      className="mt-2 text-[#B85C1B] dark:text-orange-400 font-medium hover:underline 
                               focus:outline-none focus:ring-2 focus:ring-[#B85C1B] rounded"
                      aria-expanded={!!expanded[review.id ?? ""]}
                      aria-controls={`review-${review.id}-body`}
                    >
                      {expanded[review.id ?? ""] ? "Show less" : "Read more"}
                    </button>
                  )}
                </div>

                {/* Reviewer Info */}
                <div className="flex items-center gap-3 pt-4 border-t border-gray-100 dark:border-gray-700">
                  <div className="relative">
                    {review.photo ? (
                      <div className="w-12 h-12 rounded-full overflow-hidden border-2 border-[#B85C1B]/20">
                        <Image
                          src={review.photo}
                          alt={review.name}
                          width={48}
                          height={48}
                          className="object-cover"
                          unoptimized
                        />
                      </div>
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-gradient-to-br from-[#B85C1B] to-[#E67E22] 
                                    flex items-center justify-center text-white font-bold">
                        {getInitials(review.name)}
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <h4 className="font-semibold text-gray-900 dark:text-white truncate">
                      {review.name}
                    </h4>
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                      {formatTime(review.createdAt)}
                    </p>
                  </div>
                </div>

                {/* Photo indicator */}
                {review.photo && (
                  <div className="absolute top-4 right-4 text-xs px-2 py-1 rounded-full 
                                bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300 
                                flex items-center gap-1">
                    <FiCamera /> Photo
                  </div>
                )}
              </article>
            ))}
          </div>

          {/* View All Button */}
          {showViewAllButton && reviews.length > maxReviews && (
            <div className="text-center">
              <button
                onClick={() => router.push("/testimonials")}
                className="inline-flex items-center gap-2 px-8 py-3 bg-gradient-to-r from-[#B85C1B] to-[#E67E22] 
                         text-white rounded-xl font-semibold hover:shadow-lg hover:shadow-orange-200 
                         hover:-translate-y-0.5 transition-all duration-300"
                aria-label="View all reviews"
              >
                View All {reviews.length} Reviews
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                </svg>
              </button>
            </div>
          )}
        </>
      )}

      {/* Review Modal */}
      {showModal && user && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
          onClick={handleModalClose}
        >
          <div 
            className="relative bg-white dark:bg-gray-900 rounded-2xl w-full max-w-md max-h-[90vh] 
                       overflow-y-auto shadow-2xl animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="sticky top-0 bg-white dark:bg-gray-900 p-6 border-b border-gray-200 
                          dark:border-gray-700 rounded-t-2xl z-10">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-2xl font-bold text-gray-900 dark:text-white">
                  Share Your Experience
                </h3>
                <button
                  onClick={handleModalClose}
                  disabled={loading.submit || uploadState.isUploading}
                  className="p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors 
                           disabled:opacity-50 disabled:cursor-not-allowed"
                  aria-label="Close modal"
                >
                  <FiX className="text-xl" />
                </button>
              </div>
              <p className="text-gray-600 dark:text-gray-300">
                Your feedback helps us improve and helps other customers.
              </p>
            </div>

            {/* Content */}
            <div className="p-6 space-y-6">
              {/* Rating Selection */}
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">
                  How would you rate your experience? *
                </label>
                <div className="flex gap-1">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setRating(star)}
                      onMouseEnter={() => setHoverRating(star)}
                      onMouseLeave={() => setHoverRating(0)}
                      className="p-2 transition-transform hover:scale-110 active:scale-95"
                      disabled={loading.submit}
                      aria-label={`Rate ${star} star${star !== 1 ? 's' : ''}`}
                    >
                      <FiStar
                        className={`text-3xl ${
                          star <= (hoverRating || rating)
                            ? "text-yellow-400 fill-yellow-400"
                            : "text-gray-300"
                        }`}
                      />
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-sm text-gray-500">
                  {rating === 0 ? "Select a rating" : `${rating} star${rating !== 1 ? 's' : ''} selected`}
                </p>
              </div>

              {/* Review Text */}
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Your Review *
                </label>
                <textarea
                  value={reviewText}
                  onChange={(e) => setReviewText(e.target.value)}
                  maxLength={2000}
                  rows={4}
                  className="w-full px-4 py-3 border border-gray-300 dark:border-gray-600 
                           rounded-xl bg-white dark:bg-gray-800 text-gray-900 dark:text-white
                           focus:ring-2 focus:ring-[#B85C1B] focus:border-transparent 
                           outline-none transition-all resize-none"
                  placeholder="Tell us about your experience..."
                  disabled={loading.submit}
                  aria-label="Review text"
                />
                <div className="flex justify-between mt-2">
                  <span className="text-sm text-gray-500">
                    Minimum 10 characters
                  </span>
                  <span className={`text-sm ${
                    reviewText.length < 10 ? "text-red-500" : "text-gray-500"
                  }`}>
                    {reviewText.length}/2000
                  </span>
                </div>
              </div>

              {/* Photo Upload */}
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">
                  Add a Photo (Optional)
                </label>
                
                {photoPreview ? (
                  <div className="relative">
                    <div className="w-full h-48 rounded-xl overflow-hidden border-2 border-[#B85C1B]/30">
                      <img
                        src={photoPreview}
                        alt="Preview"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={removePhoto}
                      className="absolute top-2 right-2 p-2 bg-red-500 text-white rounded-full 
                               hover:bg-red-600 transition-colors"
                      aria-label="Remove photo"
                    >
                      <FiX />
                    </button>
                  </div>
                ) : (
                  <label className={`
                    flex flex-col items-center justify-center w-full h-32 border-2 
                    border-dashed rounded-xl cursor-pointer transition-all
                    ${loading.submit 
                      ? "border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-800" 
                      : "border-gray-300 dark:border-gray-600 hover:border-[#B85C1B] hover:bg-[#B85C1B]/5"
                    }
                  `}>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handlePhotoChange}
                      disabled={loading.submit}
                    />
                    <FiUpload className={`text-2xl mb-2 ${
                      loading.submit 
                        ? "text-gray-400" 
                        : "text-gray-400 group-hover:text-[#B85C1B]"
                    }`} />
                    <span className={`text-sm ${
                      loading.submit ? "text-gray-400" : "text-gray-600 dark:text-gray-400"
                    }`}>
                      Click to upload photo (max 5MB)
                    </span>
                  </label>
                )}
                
                {uploadState.isUploading && (
                  <div className="mt-3">
                    <div className="flex justify-between text-sm text-gray-600 dark:text-gray-400 mb-1">
                      <span>Uploading photo...</span>
                      <span>{uploadState.progress}%</span>
                    </div>
                    <div className="w-full h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                      <div 
                        className="h-full bg-gradient-to-r from-[#B85C1B] to-[#E67E22] rounded-full transition-all duration-300"
                        style={{ width: `${uploadState.progress}%` }}
                      />
                    </div>
                  </div>
                )}
                
                <p className="mt-2 text-xs text-gray-500">
                  Add a photo to make your review more helpful! (Get 15% off your next purchase!)
                </p>
              </div>

              {/* User Info */}
              <div className="p-4 bg-gray-50 dark:bg-gray-800 rounded-xl">
                <p className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Reviewing as:
                </p>
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#B85C1B] to-[#E67E22] 
                                flex items-center justify-center text-white font-bold">
                    {getInitials(user.displayName || "User")}
                  </div>
                  <div>
                    <p className="font-medium text-gray-900 dark:text-white">
                      {user.displayName}
                    </p>
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      {user.email}
                    </p>
                  </div>
                </div>
              </div>

              {/* Terms */}
              <div className="text-xs text-gray-500 dark:text-gray-400 space-y-1">
                <p>
                  By submitting, you agree to our{" "}
                  <button className="text-[#B85C1B] hover:underline">Privacy Policy</button>
                  {" "}and{" "}
                  <button className="text-[#B85C1B] hover:underline">Terms of Service</button>.
                </p>
                <p>
                  Your review will be publicly visible and may be featured on our site.
                </p>
              </div>
            </div>

            {/* Footer */}
            <div className="sticky bottom-0 bg-white dark:bg-gray-900 p-6 border-t border-gray-200 
                          dark:border-gray-700 rounded-b-2xl">
              <div className="flex gap-3">
                <button
                  onClick={handleModalClose}
                  disabled={loading.submit}
                  className="flex-1 px-4 py-3 border border-gray-300 dark:border-gray-600 
                           text-gray-700 dark:text-gray-300 rounded-xl font-medium
                           hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors
                           disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSubmit}
                  disabled={loading.submit || !rating || reviewText.trim().length < 10}
                  className={`
                    flex-1 px-4 py-3 rounded-xl font-medium transition-all
                    flex items-center justify-center gap-2
                    ${loading.submit || !rating || reviewText.trim().length < 10
                      ? "bg-gray-300 dark:bg-gray-700 text-gray-500 dark:text-gray-400 cursor-not-allowed"
                      : "bg-gradient-to-r from-[#B85C1B] to-[#E67E22] text-white hover:shadow-lg"
                    }
                  `}
                >
                  {loading.submit ? (
                    <>
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                      Submitting...
                    </>
                  ) : (
                    <>
                      <FiCheck className="text-lg" />
                      Submit Review
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}